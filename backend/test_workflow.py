from datetime import datetime
from time import time
from unittest import TestCase
from unittest.mock import patch

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.pool import StaticPool

from backend.db import settings
from backend.main import app
from backend.scoring import behavior, evaluate, gain, posterior
from backend.security import windows
from backend.seed import seed
from backend.studies import check, verified_claims


class MathTests(TestCase):
    def test_score_weights_and_deadline(self):
        c = dict(id="test", eligible_years=[2], deadline="2027-01-01T00:00:00+07:00",
                 tags=["ai"], required_skills=["api", "python", "sql"])
        state = dict(user=dict(year=2, interests=["ai"], consent=True, goal="career"),
                     events=[], answers={}, skills={
                         k: dict(status="yes", source="organizer", level="verified")
                         for k in c["required_skills"]})
        r = evaluate(c, state, 0)
        self.assertEqual(r["readiness"], 100)
        self.assertEqual(r["score"], 100)
        state["skills"]["api"]["status"] = "no"
        r = evaluate(c, state, 0)
        self.assertEqual(r["missing"], ["api"])
        self.assertEqual(r["score"], round(.625 * 66.67 + 37.5, 2))
        state["events"] = [dict(competition_id="other", type="view", at=0)]
        self.assertEqual(evaluate(c, state, 0)["score"], round(.5 * 66.67 + 40, 2))
        self.assertFalse(evaluate(c, state, 2_000_000_000)["eligible"])

    def test_gain(self):
        self.assertAlmostEqual(gain([1, 1, 1], [True, True, False], 0), .918295834)
        self.assertEqual(gain([1, 1, 1], [True] * 3, 0), 0)
        self.assertEqual(posterior([.5, .5], [True, False], True, .1), (.5, [.9, .1]))

    def test_decay(self):
        now = time()
        old = [{"type": "register", "competition_id": "c1", "at": now - 30 * 86400}]
        self.assertLess(behavior(old, "c1", now), behavior(old, "c1", old[0]["at"]))
        self.assertEqual(behavior(old, "c2", now), 50)

    def test_no_invented_scale(self):
        evidence = {"a": dict(quote="Xây API bán hàng", field="experience")}
        fake = dict(text="Hệ thống chịu tải lớn", evidence_id="a")
        self.assertEqual(check(fake, evidence)["status"], "unsupported")
        with patch("backend.studies.generate", return_value={"claims": [fake]}) as generate:
            self.assertEqual(verified_claims(evidence), [])
            self.assertEqual(generate.call_count, 3)

    def test_revision(self):
        evidence = {"a": dict(quote="Xây API bán hàng", field="experience")}
        valid = dict(text="Xây API bán hàng", evidence_id="a")
        writer = {"claims": [valid]}
        reject = {"reviews": [dict(status="unclear", reason="thiếu", missing=["nguồn"])]}
        accept = {"reviews": [dict(status="supported", reason="khớp", missing=[])]}
        with patch("backend.studies.generate", side_effect=[writer, reject, writer, accept]):
            self.assertEqual(verified_claims(evidence), [valid])


class Workflow(TestCase):
    def setUp(self):
        windows.clear()
        self.addCleanup(windows.clear)
        # Demo deadlines are fixed in January 2027. The live app uses server time.
        now = datetime.fromisoformat("2026-12-17T16:00:00+07:00").timestamp()
        self.enterContext(patch("backend.scoring.time", return_value=now))
        self.enterContext(patch("backend.main.time", return_value=now))
        engine = create_engine("sqlite://", poolclass=StaticPool,
                               connect_args={"check_same_thread": False})
        self.addCleanup(engine.dispose)
        seed(engine)
        self.enterContext(patch("backend.main.engine", engine))
        self.enterContext(patch.object(settings, "llm_api_key", ""))
        self.client = TestClient(app)

    def login(self, name="minh", consent=False):
        c = TestClient(app)
        user = c.post("/api/auth/demo", json={"profile_id": name}).json()["user"]
        if consent:
            res = c.put("/api/me/preferences", json=dict(
                consent=True, goal=user["goal"], interests=user["interests"]))
            self.assertEqual(res.status_code, 200)
        return c

    def test_rank(self):
        top = []
        for name in ("minh", "lan", "newbie"):
            c = self.login(name)
            items = c.get("/api/me/recommendations").json()["items"]
            top.append(items[0]["competition"]["id"])
            for r in items:
                if r["eligible"]:
                    self.assertAlmostEqual(sum(b["points"] for b in r["breakdown"]), r["readiness"])
                else:
                    self.assertIsNone(r["score"])
        self.assertEqual(top[:2], ["c2", "c3"])
        self.assertFalse(next(i for i in items if i["competition"]["id"] == "c2")["eligible"])

    def test_adaptive(self):
        c = self.login("newbie")
        q = c.get("/api/me/recommendations").json()["question"]
        self.assertIsNotNone(q)
        seen = []
        while q:
            code = q["skill_code"]
            self.assertNotIn(code, seen)
            seen.append(code)
            self.assertLessEqual(len(seen), 3)
            res = c.post("/api/me/answers", json=dict(skill_code=code, answer="skip"))
            q = res.json()["question"]
        res = c.post("/api/me/answers", json=dict(skill_code=seen[0], answer="done"))
        self.assertEqual(res.status_code, 409)

    def test_consent_and_cv(self):
        files = {"file": ("cv.md", "Python và SQL\nChưa học máy".encode())}
        c = self.login("newbie")
        self.assertEqual(c.post("/api/me/cv", files=files).status_code, 403)
        event = dict(competition_id="c1", type="register")
        self.assertEqual(c.post("/api/me/events", json=event).status_code, 403)
        c = self.login("newbie", True)
        self.assertEqual(c.post("/api/me/events", json=event).status_code, 204)
        skills = c.post("/api/me/cv", files=files).json()["skills"]
        by_code = {s["code"]: s for s in skills}
        self.assertEqual(by_code["python"]["level"], "mentioned")
        self.assertEqual(by_code["ml"]["status"], "unknown")
        self.assertEqual(by_code["sql"]["evidence"][0]["quote"], "Python và SQL")

    def test_github_to_portfolio(self):
        c = self.login(consent=True)
        commits = {"minh/demo": [dict(author="minh", quote="Viết API", sha="abc")]}
        with patch("backend.main.public_commits", return_value=commits):
            skills = c.post("/api/me/github", json=dict(username="minh")).json()["skills"]
        self.assertEqual(next(s for s in skills if s["code"] == "api")["source"], "github")
        payload = dict(competition_id="c1", repo_url="https://github.com/minh/demo")
        study = c.post("/api/me/case-studies", json=payload).json()
        self.assertEqual(study["claims"][0]["source"], "github")
        edit = dict(claims=[dict(id=study["claims"][0]["id"], text="API mới")], approved=True)
        result = c.put("/api/me/case-studies/" + study["id"], json=edit).json()
        self.assertEqual(result["claims"][0]["source"], "self")
        self.assertNotEqual(result["claims"][0]["evidence_ids"], study["claims"][0]["evidence_ids"])

    def test_ownership_approval_delete(self):
        a, b = self.login(consent=True), self.login(consent=True)
        path = "/api/me/case-studies"
        payload = dict(competition_id="c1", experience="Xây API bán hàng")
        res = a.post(path, json=payload)
        self.assertEqual(res.headers["X-Case-Mode"], "template")
        draft = res.json()
        self.assertFalse(a.get("/api/me/portfolio").json()["items"])
        url = path + "/" + draft["id"]
        update = dict(approved=True, claims=[dict(id=draft["claims"][0]["id"], text="Viết API")])
        self.assertEqual(b.put(url, json=update).status_code, 404)
        self.assertEqual(a.put(url, json=update).json()["claims"][0]["source"], "self")
        self.assertEqual(len(a.get("/api/me/portfolio").json()["items"]), 1)
        self.assertFalse(b.get("/api/me/portfolio").json()["items"])
        token = a.cookies.get("hustly_session")
        self.assertEqual(a.delete("/api/me/data").status_code, 204)
        a.cookies.set("hustly_session", token)
        self.assertEqual(a.get("/api/me/portfolio").status_code, 401)

    def test_security(self):
        self.assertEqual(self.client.get("/api/me/skills").status_code, 401)
        self.assertEqual(self.client.get("/api/me/skills", headers={"Origin": "https://other.test"}).status_code, 403)
        with patch.object(settings, "rate_limit_per_minute", 1):
            self.assertEqual(self.client.get("/api/competitions").status_code, 429)

    def test_profile_switch_invalidates_previous_cookie(self):
        c = self.login()
        token = c.cookies.get("hustly_session")
        login = c.post("/api/auth/demo", json={"profile_id": "lan"})
        self.assertEqual(login.json()["user"]["id"], "lan")
        self.assertIn("HttpOnly", login.headers["set-cookie"])
        self.assertIn("SameSite=lax", login.headers["set-cookie"])
        self.client.cookies.set("hustly_session", token)
        self.assertEqual(self.client.get("/api/me/skills").status_code, 401)
        self.assertEqual(c.get("/api/me/skills").status_code, 200)

    def test_cannot_register_if_ineligible_or_past_deadline(self):
        c = self.login("newbie", True)
        path = "/api/me/recommendations"
        before = c.get(path).json()
        event = dict(type="register", competition_id="c2")
        self.assertEqual(c.post("/api/me/events", json=event).status_code, 409)
        event["competition_id"] = "c1"
        deadline = next(r["competition"]["deadline"] for r in before["items"]
                        if r["competition"]["id"] == "c1")
        with patch("backend.main.time", return_value=datetime.fromisoformat(deadline).timestamp()):
            # Refresh the test session so the deadline, not session expiry, drives the result.
            later = self.login("newbie", True)
            response = later.post("/api/me/events", json=event)
            self.assertEqual(response.status_code, 409)
            self.assertIn("hết hạn", response.json()["error"]["message"])

    def test_catalog_facts_and_recommendations_repeat_five_times(self):
        c = self.login()
        catalog = {r["id"]: r for r in c.get("/api/competitions").json()["items"]}
        results = [c.get("/api/me/recommendations").json() for _ in range(5)]
        for result in results:
            self.assertEqual(result, results[0])
            self.assertEqual({r["competition"]["id"]: r["competition"] for r in result["items"]},
                             catalog)
            self.assertEqual(result["items"][0]["competition"]["id"], "c2")

    def test_invalid_input_no_stale_result_or_mutation(self):
        c = self.login(consent=True)
        prefs = dict(interests=["AI", "ai"], goal="experience", consent=True)
        url = "/api/me/preferences"
        self.assertEqual(c.put(url, json=prefs).json()["interests"], ["ai"])
        before = c.get("/api/me/recommendations").json()
        bad = c.put(url, json={**prefs, "interests": ["web"] * 41})
        self.assertEqual(bad.status_code, 422)
        self.assertIn("40", bad.json()["error"]["message"])
        self.assertEqual(set(bad.json()), {"error"})
        self.assertEqual(c.get("/api/me/recommendations").json(), before)
        for text in ("", "a" * 2001, "ý. " * 13, "CV\x00"):
            res = c.post("/api/me/case-studies", json=dict(competition_id="c1", role=text))
            self.assertEqual(res.status_code, 422)
            self.assertEqual(set(res.json()), {"error"})
        self.assertEqual(c.get("/api/me/portfolio").json(), {"items": []})

    def test_invalid_cv_and_unknown_repository(self):
        c = self.login(consent=True)
        before = c.get("/api/me/skills").json()
        for filename, content, status in [("cv.txt", b"x" * 2_000_001, 413),
                                           ("cv.pdf", b"not a PDF", 422),
                                           ("cv.zip", b"wrong type", 415)]:
            self.assertEqual(c.post("/api/me/cv", files={"file": (filename, content)}).status_code, status)
        self.assertEqual(c.get("/api/me/skills").json(), before)
        draft = c.post("/api/me/case-studies", json=dict(
            competition_id="c1", repo_url="https://github.com/minh/unknown"))
        self.assertIn("commit", draft.json()["error"]["message"])

    def test_text_is_escaped_in_transit(self):
        c = self.login(consent=True)
        text = "<script>demo</script>"
        res = c.post("/api/me/case-studies", json=dict(competition_id="c1", role=text))
        self.assertNotIn("<script>", res.text)
        self.assertIn(text, res.json()["claims"][0]["text"])
