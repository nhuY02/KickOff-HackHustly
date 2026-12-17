import json
from unittest import TestCase
from unittest.mock import Mock, patch

import httpx
from fastapi import HTTPException

from backend.db import settings
from backend.evidence import public_commits
from backend.studies import UnsafeInput, armor, generate, write_study


class IntegrationTests(TestCase):
    def setUp(self):
        self.enterContext(patch.multiple(
            settings, llm_api_key="test", llm_base_url="https://model.test/v1",
            llm_model_writer="writer", llm_model_checker="checker", model_armor_enabled=False,
            github_token="", max_claim_revisions=2,
        ))

    def test_linked_commit_author(self):
        def reply(req):
            if req.url.path.endswith("/repos"):
                return httpx.Response(200, json=[dict(full_name="lan/demo", private=False)])
            self.assertEqual(req.url.params["author"], "lan")
            return httpx.Response(200, json=[
                dict(author=None, commit=dict(message="SQL")),
                dict(author=dict(login="other"), commit=dict(message="Python")),
                dict(author=dict(login="Lan"), commit=dict(message="Viết API"), sha="abc")])

        client = httpx.Client(base_url="https://api.github.com", transport=httpx.MockTransport(reply))
        with patch("backend.evidence.httpx.Client", return_value=client):
            self.assertEqual(public_commits("@lan"), {
                "lan/demo": [dict(quote="Viết API", sha="abc", author="Lan")]})

    def test_model_input_and_output(self):
        with patch("backend.studies.armor") as screen, patch("backend.studies.httpx.post") as post:
            post.return_value.raise_for_status.return_value.json.return_value = {
                "choices": [{"message": {"content": "{}"}}]}
            self.assertEqual(generate("writer", "test", {}), {})
            self.assertEqual([c.args[1] for c in screen.call_args_list], [False, True])
            self.assertTrue(post.call_args.args[0].endswith("/chat/completions"))
            self.assertNotIn("tools", post.call_args.kwargs["json"])
            self.assertEqual(post.call_args.kwargs["json"]["temperature"], 0)
            self.assertEqual(post.call_args.kwargs["json"]["messages"][0]["role"], "system")

    def test_armor_block(self):
        self.enterContext(patch.multiple(settings, model_armor_enabled=True,
                          google_application_credentials="", model_armor_location="us-central1",
                          google_cloud_project="demo", model_armor_input_template="test"))
        self.enterContext(patch("google.auth.default", return_value=(Mock(token="test"), None)))
        with patch("backend.studies.httpx.post") as post:
            post.return_value.raise_for_status.return_value.json.return_value = {
                "sanitizationResult": {"invocationResult": "SUCCESS", "filterMatchState": "MATCH_FOUND"}}
            with self.assertRaises(ValueError):
                armor("test", False)
            self.assertTrue(post.call_args.args[0].endswith(":sanitizeUserPrompt"))

    def test_offline(self):
        with self.assertLogs("backend.studies", level="WARNING") as logs, patch(
                "backend.studies.generate", side_effect=httpx.TimeoutException("private detail")):
            result, fallback = write_study("c1", {"ev": dict(
                field="role", quote="Lập trình", source="self")})
            self.assertTrue(fallback)
            self.assertEqual(result["claims"][0]["evidence_ids"], ["ev"])
            self.assertNotIn("private detail", str(logs.output))
            self.assertNotIn("Lập trình", str(logs.output))

    def test_transient_failure_only_retried_once(self):
        request = httpx.Request("POST", "https://model.test")
        ok = httpx.Response(200, request=request, json={"choices": [{"message": {"content": "{}"}}]})
        with patch("backend.studies.sleep") as pause, patch("backend.studies.httpx.post") as post:
            post.side_effect = [httpx.Response(503, request=request), ok]
            self.assertEqual(generate("writer", "test", {}), {})
            self.assertEqual(post.call_count, 2)
            pause.assert_called_once()
            post.reset_mock()
            post.side_effect = [httpx.Response(401, request=request)]
            with self.assertRaises(httpx.HTTPStatusError):
                generate("writer", "test", {})
            self.assertEqual(post.call_count, 1)

    def test_rejected_claim_cannot_return_after_checker_timeout(self):
        evidence = {"a": dict(field="experience", quote="Xây API", source="self")}
        responses = [{"claims": [dict(text="Xây API", evidence_id="a")]},
                     {"reviews": [dict(status="unclear", missing=["chi tiết"], reason="chưa rõ")]},
                     httpx.ReadTimeout("offline")]
        with self.assertLogs("backend.studies"), patch("backend.studies.generate", side_effect=responses):
            result, fallback = write_study("c1", evidence)
        self.assertTrue(fallback)
        self.assertEqual(result["claims"], [])

    def test_model_armor_match_stops_generation(self):
        with patch("backend.studies.armor", side_effect=UnsafeInput()), \
                patch("backend.studies.httpx.post") as post, self.assertRaises(HTTPException) as ctx:
            write_study("c1", {"a": dict(field="role", quote="test", source="self")})
        self.assertEqual(ctx.exception.status_code, 422)
        post.assert_not_called()

    def test_alternate_message_shapes_still_require_review(self):
        evidence = {"a": dict(field="experience", quote="Xây API bán hàng", source="self")}
        claim = dict(evidence_id="a", text="Xây API bán hàng")
        review = dict(status="supported", reason="Đúng nguồn", missing=[])
        writer = {"content": [{"type": "text", "text": json.dumps(claim)}]}
        checker = {"choices": [{"message": {"content": "```JSON\n" + json.dumps([review]) + "\n```"}}]}
        with patch("backend.studies.complete", side_effect=[writer, checker]) as calls:
            result, fallback = write_study("c1", evidence)
            self.assertEqual([c.args[1] for c in calls.call_args_list], ["writer", "checker"])
        self.assertFalse(fallback)
        self.assertEqual(result["claims"][0]["text"], claim["text"])

    def test_malformed_provider_reply_is_diagnosed_without_exposing_content(self):
        evidence = {"a": dict(field="role", quote="Lập trình", source="self")}
        claim = dict(evidence_id="a", text="Lập trình")
        writer = {"choices": [{"message": {"content": json.dumps({"claims": [claim]})}}]}
        cases = [
            ([{"error": "sensitive"}], "claims.provider.error"),
            ([{"choices": [{}]}], "claims.provider.message"),
            ([{"content": "not json"}], "claims.provider.json"),
            ([{"content": '{"unknown": "sensitive"}'}], "invalid format: claims"),
            ([writer, {"content": "{}"}], "invalid format: reviews"),
            ([writer, {"content": '{"reviews": []}'}], "reviews.count"),
        ]
        for replies, diagnostic in cases:
            with self.subTest(diagnostic=diagnostic), patch("backend.studies.complete", side_effect=replies), \
                    self.assertLogs("backend.studies") as logs:
                result, fallback = write_study("c1", evidence)
                self.assertTrue(fallback)
                self.assertEqual(result["claims"][0]["source"], "self")
            self.assertIn(diagnostic, str(logs.output))
            self.assertNotIn("sensitive", str(logs.output))
            self.assertNotIn("Lập trình", str(logs.output))

    def test_grounded_claims_repeat_five_times_without_invented_dates_or_foreign_sources(self):
        evidence = {
            "a": dict(field="role", quote="Lập trình", source="self"),
            "b": dict(field="experience", quote="Xây API bán hàng", source="github"),
        }
        supported = dict(status="supported", missing=[], reason="Có nguồn")
        for i in range(5):
            valid = [dict(text=e["quote"], evidence_id=k) for k, e in evidence.items()]
            if i % 2:
                valid.reverse()
            bad = [dict(text="Đạt giải ngày 20/12/2026", evidence_id="b"),
                   dict(text="Lập trình", evidence_id="foreign")]
            with patch("backend.studies.generate", side_effect=[
                {"claims": valid + bad}, {"reviews": [supported, supported]}, {"claims": []}
            ]):
                result, fallback = write_study("c1", evidence)
            self.assertFalse(fallback)
            self.assertEqual([(c["text"], c["source"], c["evidence_ids"]) for c in result["claims"]],
                             [("Lập trình", "self", ["a"]), ("Xây API bán hàng", "github", ["b"])])
