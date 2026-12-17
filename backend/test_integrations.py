from unittest import TestCase
from unittest.mock import Mock, patch

import httpx

from backend.db import settings
from backend.evidence import public_commits
from backend.studies import armor, generate, write_study


class IntegrationTests(TestCase):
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
                "candidates": [{"content": {"parts": [{"text": "{}"}]}}]}
            self.assertEqual(generate("writer", "test", {}), {})
            self.assertEqual([c.args[1] for c in screen.call_args_list], [False, True])
            self.assertNotIn("tools", post.call_args.kwargs["json"])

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
        with patch.object(settings, "gemini_api_key", "test"), patch(
                "backend.studies.generate", side_effect=httpx.TimeoutException("offline")):
            result, fallback = write_study("c1", {"ev": dict(
                field="role", quote="Lập trình", source="self")})
            self.assertTrue(fallback)
            self.assertEqual(result["claims"][0]["evidence_ids"], ["ev"])
