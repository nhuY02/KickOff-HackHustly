"""Unit tests for the Vilao Tool Calling Agent loop and HITL approval rules."""
import json
from unittest import TestCase
from unittest.mock import patch

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.pool import StaticPool

from backend.llm import Turn
from backend.main import app
from backend.security import windows
from backend.seed import seed


class AgentToolCallingTests(TestCase):
    def setUp(self):
        windows.clear()
        engine = create_engine("sqlite://", poolclass=StaticPool,
                               connect_args={"check_same_thread": False})
        self.addCleanup(engine.dispose)
        seed(engine)
        self.enterContext(patch("backend.main.engine", engine))
        self.client = TestClient(app)

    def login_it(self):
        res = self.client.post("/api/auth/demo", json={"profile_id": "it"})
        self.assertEqual(res.status_code, 200)

    def test_profile_and_consent_endpoints(self):
        self.login_it()
        prof = self.client.get("/api/me/profile")
        self.assertEqual(prof.status_code, 200)
        data = prof.json()
        self.assertEqual(data["id"], "minh")
        self.assertLessEqual(len(data["skillset"]), 5)

        consent_res = self.client.put("/api/me/consent", json={"read_cv": True, "read_github": True})
        self.assertEqual(consent_res.status_code, 204)
        updated = self.client.get("/api/me/profile").json()
        self.assertEqual(updated["consent"], {"read_cv": True, "read_github": True})

    def test_tool_calling_hitl_reject_and_single_approve(self):
        self.login_it()
        # Simulate LLM calling get_profile -> update_profile (HITL)
        turns = [
            Turn("", [{"id": "c1", "type": "function", "function": {"name": "get_profile", "arguments": "{}"}}], 100),
            Turn("Đề xuất cập nhật kỹ năng.", [{
                "id": "c2",
                "type": "function",
                "function": {
                    "name": "update_profile",
                    "arguments": json.dumps({"skillset": ["Python", "FastAPI", "AI Agent"], "reason": "Khớp cuộc thi AI"}),
                },
            }], 120),
        ]
        with patch("backend.agent.chat", side_effect=turns):
            res = self.client.post("/api/agent/runs", json={"message": "Cập nhật kỹ năng giúp mình"})
            self.assertEqual(res.status_code, 200)
            run = res.json()
            self.assertEqual(run["status"], "waiting_approval")
            approval_card = next(c for c in run["cards"] if c["type"] == "approval")

        # Profile must NOT have changed before user approval
        before_skills = self.client.get("/api/me/profile").json()["skillset"]
        self.assertNotIn("AI Agent", before_skills)

        # Reject -> profile stays unchanged
        rej = self.client.post(f"/api/agent/approvals/{approval_card['approval_id']}",
                               json={"decision": "reject", "edited": None})
        self.assertEqual(rej.status_code, 200)
        self.assertEqual(self.client.get("/api/me/profile").json()["skillset"], before_skills)

        # Second attempt on same approval must fail (409)
        dup = self.client.post(f"/api/agent/approvals/{approval_card['approval_id']}",
                               json={"decision": "approve", "edited": None})
        self.assertEqual(dup.status_code, 409)

        # New run + approve -> profile updates once
        with patch("backend.agent.chat", side_effect=turns):
            run2 = self.client.post("/api/agent/runs", json={"message": "Cập nhật kỹ năng giúp mình"}).json()
            appr2 = next(c for c in run2["cards"] if c["type"] == "approval")

        ok = self.client.post(f"/api/agent/approvals/{appr2['approval_id']}",
                              json={"decision": "approve", "edited": {"skillset": ["Python", "AI Agent"]}})
        self.assertEqual(ok.status_code, 200)
        self.assertEqual(self.client.get("/api/me/profile").json()["skillset"], ["Python", "AI Agent"])

    def test_match_profile_uses_ephemeral_chat_context_without_mutating_profile(self):
        self.client.post("/api/auth/demo", json={"profile_id": "newbie"})
        before_profile = self.client.get("/api/me/profile").json()
        with patch("backend.agent.chat", side_effect=[
            Turn("", [{
                "id": "c1",
                "type": "function",
                "function": {
                    "name": "match_profile",
                    "arguments": json.dumps({
                        "inferred_interests": ["it", "ai"],
                        "inferred_goals": ["career", "experience"],
                        "stated_skills": [
                            {"skill_code": "python", "level": "done"},
                            {"skill_code": "ml", "level": "learning"},
                        ],
                    }),
                },
            }, {
                "id": "c2",
                "type": "function",
                "function": {"name": "select_question", "arguments": "{}"},
            }], 30),
            Turn("Đã đối chiếu theo sở thích và kỹ năng bạn chia sẻ.", [], 20),
        ]):
            run = self.client.post("/api/agent/runs", json={"message": "Mình thích AI & Python, còn yếu ML"}).json()
        # Should NOT re-ask python or ml since the user already stated them
        q_cards = [c for c in run["cards"] if c.get("type") == "question"]
        for qc in q_cards:
            self.assertNotIn(qc["skill_code"], ("python", "ml"))
        # Stored profile must remain unchanged (HITL preserved)
        after_profile = self.client.get("/api/me/profile").json()
        self.assertEqual(after_profile["skillset"], before_profile["skillset"])
