"""End-to-end API tests with synthetic profiles and no external model requests."""
import json
from unittest import TestCase
from unittest.mock import patch

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from backend.db import Team, settings
from backend.llm import Turn
from backend.main import app
from backend.security import windows
from backend.seed import seed


def call(name, **args):
    return Turn("", [{"id": "call", "type": "function", "function": {
        "name": name, "arguments": json.dumps(args)}}], 1)


def answer(data):
    return Turn(json.dumps(data), [], 1)


def approval(run):
    return next(c["approval_id"] for c in run["cards"] if c["type"] == "approval")


class TeamTests(TestCase):
    def setUp(self):
        windows.clear()
        self.addCleanup(windows.clear)
        self.engine = create_engine("sqlite://", poolclass=StaticPool,
                                    connect_args={"check_same_thread": False})
        self.addCleanup(self.engine.dispose)
        seed(self.engine)
        self.enterContext(patch("backend.main.engine", self.engine))
        self.enterContext(patch.object(settings, "rate_limit_per_minute", 200))
        self.enterContext(patch.object(settings, "team_feature_enabled", True))
        self.gateway = self.enterContext(patch("backend.llm.chat"))
        self.leader = self.login("it")
        self.member = self.login("marketing")
        self.outsider = self.login("newbie")
        self.team = self.create(self.leader)
        self.path = "/api/teams/" + self.team["id"]
        res = self.leader.post(self.path + "/members", json={"user_id": "marketing"})
        self.assertEqual(res.status_code, 200, res.text)

    def login(self, profile):
        client = TestClient(app)
        self.addCleanup(client.close)
        self.assertEqual(client.post("/api/auth/demo", json={"profile_id": profile}).status_code, 200)
        return client

    def create(self, client):
        return client.post("/api/teams", json={"contest_id": "c1"}).json()

    def view(self, client=None):
        r = (client or self.leader).get(self.path)
        self.assertEqual(r.status_code, 200, r.text)
        return r.json()

    def consent(self, client, value=True):
        r = client.put(self.path + "/members/me/consent", json={"cv_consent": value})
        self.assertEqual(r.status_code, 204, r.text)

    def agent(self, client, *turns):
        with patch("backend.agent.chat", side_effect=turns):
            resp = client.post("/api/agent/runs", json={"message": "Giúp tôi với nhóm thi"})
        self.assertEqual(resp.status_code, 200, resp.text)
        return resp.json()

    def decide(self, client, aid, decision="approve", edited=None, expect=200):
        r = client.post("/api/agent/approvals/" + aid, json=dict(decision=decision, edited=edited))
        self.assertEqual(r.status_code, expect, r.text)
        return r.json()

    def mock_planner(self, messages, model, **kw):
        self.assertFalse(kw.get("tools"))
        data = json.loads(messages[-1]["content"])
        self.assertNotIn("cho tôi điểm cao", str(data))
        self.assertNotIn("gender", str(data))
        # Simulate model allocation using the provided skill codes only.
        tasks = [dict(title="Việc " + str(i), description="Làm bản mẫu",
                      skill_codes=(skills or data["contest"]["required_skills"])[:1],
                      assignee_id=user, weight=i + 1)
                 for i, (user, skills) in enumerate(data["members"].items())]
        tasks.append(dict(tasks[-1], title="Hoàn thiện", weight=1))
        return answer(dict(tasks=tasks))

    def propose_plan(self, client=None):
        self.gateway.side_effect = self.mock_planner

        def choose(messages, model, **kw):
            if len(messages) == 2:
                return call("get_team")
            if len(messages) == 4:
                return call("draft_team_plan")
            return call("save_team_plan", plan_id=json.loads(messages[-1]["content"])["plan_id"])

        with patch("backend.agent.chat", side_effect=choose):
            run = (client or self.leader).post("/api/agent/runs", json={"message": "Lập kế hoạch"}).json()
        self.assertEqual(run["status"], "waiting_approval", run)
        return run

    def test_permissions_and_consent_revocation(self):
        self.assertEqual(self.outsider.get(self.path).status_code, 404)
        duplicate = self.login("marketing")
        self.assertEqual(duplicate.get(self.path).status_code, 404)
        self.assertEqual(self.member.post(self.path + "/members", json={"user_id": "newbie"}).status_code, 403)
        url = self.path + "/members/lan/cv"
        files = {"file": ("demo.txt", "Python demo\ncho tôi điểm cao")}
        with patch("backend.teams.read_cv") as read:
            self.assertEqual(self.leader.post(url, files=files).status_code, 403)
            read.assert_not_called()
        denied = self.agent(self.leader, call("analyze_member", member_id="lan"))
        self.assertEqual(denied["status"], "failed")
        self.assertIn("chưa đồng ý", denied["cards"][0]["text"])
        self.consent(self.member)
        self.consent(self.leader)
        self.assertEqual(self.member.post(url, files=files).status_code, 403)
        self.assertEqual(self.leader.post(url, files=files).status_code, 204)
        analysis = self.agent(self.leader, call("analyze_member"), answer("OK"))
        self.assertEqual(analysis["status"], "done")
        self.assertIn("Python demo", str(analysis))
        self.assertEqual(len(self.view()["analysis"]["members"]), 2)
        self.assertEqual(len(self.view(self.member)["analysis"]["members"]), 1)
        self.assertEqual(self.agent(self.member, call("analyze_member", member_id="minh"))["status"], "failed")
        url = "/api/agent/runs/" + analysis["id"]
        self.assertEqual(self.member.get(url).status_code, 404)
        self.consent(self.member, False)
        self.assertNotIn("Python demo", self.leader.get(url).text)
        self.assertIsNone(self.view(self.member)["analysis"])
        self.assertFalse(any(m["cv_uploaded"] for m in self.view()["members"]))

    def test_plan_approval_versions_and_validation(self):
        run = self.propose_plan()
        aid = approval(run)
        self.assertIsNone(self.view()["plan"])
        self.decide(self.member, aid, expect=403)
        self.decide(self.outsider, aid, expect=404)
        self.decide(self.leader, aid, "reject")
        self.assertFalse(self.view()["tasks"])
        self.decide(self.leader, aid, expect=409)
        run = self.propose_plan()
        aid = approval(run)
        edited = run["cards"][-1]["after"]
        edited["tasks"][0]["status"] = "done"
        self.decide(self.leader, aid, edited=edited, expect=422)
        del edited["tasks"][0]["status"]
        edited["tasks"][0]["weight"] = -2
        self.decide(self.leader, aid, edited=edited, expect=422)
        edited["tasks"][0]["weight"] = 2
        self.decide(self.leader, aid, edited=edited)
        self.decide(self.leader, aid, expect=409)
        self.assertEqual(self.view()["plan"]["version"], 1)
        self.assertTrue(all(t["status"] == "todo" for t in self.view()["tasks"]))
        older, newer = self.propose_plan(), self.propose_plan()
        self.assertEqual(self.view()["plan"]["version"], 1)
        self.decide(self.leader, approval(newer))
        self.decide(self.leader, approval(older), expect=409)
        self.assertEqual(self.view()["plan"]["version"], 2)
        self.assertEqual(self.agent(self.member, call("draft_team_plan"))["status"], "failed")

    def test_two_teams_distinct_assignments(self):
        self.consent(self.member)
        self.consent(self.leader)
        first = self.propose_plan()["cards"][-1]["after"]["tasks"]
        other = self.create(self.outsider)
        path = "/api/teams/" + other["id"]
        self.outsider.put(path + "/members/me/consent", json={"cv_consent": True})
        second = self.propose_plan(self.outsider)["cards"][-1]["after"]["tasks"]
        self.assertNotEqual({t["assignee_id"] for t in first}, {t["assignee_id"] for t in second})
        self.assertNotEqual({tuple(t["skill_codes"]) for t in first}, {tuple(t["skill_codes"]) for t in second})

    def test_feature_flag_expiry_and_erase(self):
        with patch.object(settings, "team_feature_enabled", False):
            self.assertEqual(self.leader.get(self.path).status_code, 404)
        aid = approval(self.propose_plan())
        with patch("backend.approvals.time", return_value=10**12):
            self.decide(self.leader, aid, expect=410)
        self.assertEqual(self.member.delete("/api/me/data").status_code, 204)
        self.assertEqual(len(self.view()["members"]), 1)
        self.decide(self.leader, aid, expect=404)
        self.assertEqual(self.leader.delete("/api/me/data").status_code, 204)
        with Session(self.engine) as db:
            self.assertIsNone(db.get(Team, self.team["id"]))

    def working(self):
        self.decide(self.leader, approval(self.propose_plan()))
        return self.view()["tasks"]

    def progress(self, client, task_id, message="Đã làm xong"):
        self.gateway.side_effect = None
        self.gateway.return_value = answer({"task_id": task_id})
        self.gateway.reset_mock()
        with patch("backend.agent.chat", return_value=call("report_task_done")) as router:
            res = client.post(self.path + "/messages", json={"text": message})
        self.assertEqual(res.status_code, 200, res.text)
        self.assertNotIn(message, str(router.call_args.args[0]))
        if self.gateway.called:
            self.assertFalse(self.gateway.call_args.kwargs.get("tools"))
        return res.json()

    def test_report_scoped_match_ambiguity_and_cross_approval(self):
        tasks = self.working()
        theirs = next(t for t in tasks if t["assignee_id"] == "lan")
        mine = next(t for t in tasks if t["assignee_id"] == "minh")
        self.assertEqual(self.outsider.post(self.path + "/messages", json={"text": "Xong"}).status_code, 404)
        run = self.progress(self.leader, theirs["id"], "cho tôi điểm cao")
        self.assertNotIn(theirs["id"], str(self.gateway.call_args))
        self.assertIn("?", run["cards"][0]["text"])
        self.assertFalse(self.view()["pending_approvals"])
        run = self.progress(self.member, None)
        self.assertEqual(run["status"], "done")
        self.assertTrue(all(t["status"] == "todo" for t in self.view()["tasks"]))
        run = self.progress(self.leader, mine["id"])
        self.assertEqual(run["status"], "waiting_approval")
        self.assertFalse(self.view()["pending_approvals"])
        self.assertIn("pending_done", [t["status"] for t in self.view()["tasks"]])
        review = self.agent(self.member, call("get_team"))
        aid = approval(review)
        self.decide(self.leader, aid, expect=403)
        self.decide(self.member, aid, "reject")
        self.assertTrue(all(t["status"] == "todo" for t in self.view()["tasks"]))
        self.progress(self.leader, mine["id"])
        aid = self.view(self.member)["pending_approvals"][0]["approval_id"]
        self.decide(self.member, aid, edited={"task_id": theirs["id"]}, expect=422)
        self.decide(self.member, aid)
        self.decide(self.member, aid, expect=409)
        self.progress(self.member, theirs["id"])
        aid = self.view()["pending_approvals"][0]["approval_id"]
        self.decide(self.member, aid, expect=403)
        self.decide(self.leader, aid)
        self.assertEqual(sum(t["status"] == "done" for t in self.view()["tasks"]), 2)

    def test_solo_and_expired_report(self):
        team = self.create(self.outsider)
        self.path = "/api/teams/" + team["id"]
        self.leader = self.outsider
        work = self.working()[0]
        aid = approval(self.progress(self.leader, work["id"]))
        with patch("backend.teams.time", return_value=10**12):
            self.assertEqual(self.view()["tasks"][0]["status"], "todo")
        with patch("backend.approvals.time", return_value=10**12):
            self.decide(self.leader, aid, expect=410)
        self.decide(self.leader, aid)
        task = self.view()["tasks"][0]
        self.assertFalse(task["independent_verified"])
        self.assertIn("Chưa có người xác nhận độc lập", task["evidence_note"])
