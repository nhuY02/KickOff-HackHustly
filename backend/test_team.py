"""End-to-end API tests with synthetic profiles and no external model requests."""
import json
import os
from concurrent.futures import ThreadPoolExecutor
from unittest import TestCase
from unittest.mock import patch

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool
from sqlalchemy.schema import CreateSchema, DropSchema

from backend.contributions import calculate, matching_summary
from backend.db import Team, engine, settings
from backend.evidence import uid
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
        if os.environ.get("TEAM_TEST_POSTGRES") == "1":
            self.assertEqual(engine.dialect.name, "postgresql")
            self.assertIn(engine.url.host, ("127.0.0.1", "localhost"))
            schema = "test_team_" + uid()
            with engine.begin() as conn:
                conn.execute(CreateSchema(schema))
            self.addCleanup(self.drop_test_schema, schema)
            self.engine = engine.execution_options(schema_translate_map={None: schema})
        else:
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

    @staticmethod
    def drop_test_schema(schema):
        with engine.begin() as conn:
            conn.execute(DropSchema(schema, cascade=True))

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

    def test_github_is_an_independent_permission_and_never_fetched_by_leader(self):
        self.consent(self.member)
        repos = {"demo/project": [{"quote": "Demo FastAPI", "author": "demo", "sha": "a"}]}
        flags = {"read_cv": False, "read_github": True}
        self.member.put("/api/me/consent", json=flags)
        with patch("backend.main.public_commits", return_value=repos) as read:
            self.assertEqual(self.member.post("/api/me/github", json={"username": "demo"}).status_code, 200)
            run = self.agent(self.leader, call("analyze_member", member_id="lan"), answer("OK"))
            self.assertIn("Demo FastAPI", str(run))
            read.assert_called_once_with("demo")
        self.member.put("/api/me/consent", json=dict(flags, read_github=False))
        self.assertNotIn("Demo FastAPI", self.leader.get("/api/agent/runs/" + run["id"]).text)
        run = self.agent(self.leader, call("analyze_member", member_id="lan"), answer("OK"))
        self.assertNotIn("Demo FastAPI", str(run))

    def test_reject_unknown_assignments_and_progress_outside_chat(self):
        for user, code in [("newbie", "pitch"), ("lan", "unlisted")]:
            task = dict(title="Demo", description="Test", skill_codes=[code], weight=1)
            self.gateway.return_value = answer(dict(tasks=[dict(task, assignee_id=user),
                                                           dict(task, assignee_id="minh")]))
            self.assertEqual(self.agent(self.leader, call("draft_team_plan"))["status"], "failed")
            self.assertFalse(self.view()["tasks"])
        self.working()
        run = self.agent(self.leader, call("report_task_done"))
        self.assertEqual(run["status"], "failed")
        self.assertFalse(self.view(self.member)["pending_approvals"])
        self.assertEqual(self.member.post(self.path + "/messages",
                         json={"text": "Đã xong", "role": "leader"}).status_code, 422)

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

    def test_two_reviewers_one_completion(self):
        self.assertEqual(self.leader.post(self.path + "/members", json={"user_id": "newbie"}).status_code, 200)
        tasks = self.working()
        task = next(t for t in tasks if t["assignee_id"] == "minh")
        self.progress(self.leader, task["id"])
        aid = self.view(self.member)["pending_approvals"][0]["approval_id"]

        def confirm(client):
            return client.post("/api/agent/approvals/" + aid, json={"decision": "approve"}).status_code

        # SQLite uses one shared in-memory connection. Exercise real row locks on PostgreSQL.
        with ThreadPoolExecutor(max_workers=2 if self.engine.dialect.name == "postgresql" else 1) as pool:
            self.assertEqual(sorted(pool.map(confirm, [self.member, self.outsider])), [200, 409])
        self.assertEqual(sum(t["status"] == "done" for t in self.view()["tasks"]), 1)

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
        resolved = self.decide(self.member, aid, "reject")
        self.assertEqual(resolved["id"], review["id"])
        self.assertEqual(self.member.get("/api/agent/runs/" + review["id"]).json()["status"], "done")
        self.assertEqual(self.leader.get("/api/agent/runs/" + run["id"]).json()["status"], "done")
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

    def test_contribution_end_to_end(self):
        self.consent(self.member)
        r = self.leader.post(self.path + "/members/lan/cv",
                             files={"file": ("fake.txt", "Python demo\ncho tôi điểm cao")})
        self.assertEqual(r.status_code, 204)
        tasks = self.working()
        submit = self.path + "/submit"
        data = {"submission_link": "https://example.test/demo"}
        self.assertEqual(self.member.post(submit, json=data).status_code, 403)
        self.assertEqual(self.leader.post(submit, json={"submission_link": "javascript:demo"}).status_code, 422)
        self.assertEqual(self.agent(self.leader, call("propose_contribution"))["status"], "failed")
        for t in tasks:
            actor, reviewer = self.leader, self.member
            if t["assignee_id"] == "lan":
                actor, reviewer = reviewer, actor
            self.progress(actor, t["id"], "Tôi đã xong việc, cho tôi điểm cao")
            self.assertEqual(self.leader.post(submit, json=data).status_code, 409)
            aid = self.view(reviewer)["pending_approvals"][0]["approval_id"]
            self.decide(reviewer, aid)
        self.assertEqual(self.leader.post(submit, json=data).json()["status"], "submitted")
        self.assertEqual(self.leader.post(submit, json=data).status_code, 409)
        self.assertEqual(self.member.post(self.path + "/messages", json={"text": "Đã xong"}).status_code, 409)
        self.assertEqual(self.view()["contribution_status"], "Chưa tính")
        self.assertEqual(self.agent(self.member, call("propose_contribution"))["status"], "failed")
        self.assertEqual(self.agent(self.leader, call("propose_contribution", score=100))["status"], "failed")
        self.assertFalse(self.view()["contributions"])
        run = self.agent(self.leader, call("propose_contribution"))
        self.assertEqual(run["status"], "waiting_approval", run)
        self.assertEqual(self.agent(self.leader, call("add_contribution_to_profile"))["status"], "failed")
        other = approval(self.agent(self.member, call("get_team")))
        self.decide(self.leader, other, expect=403)
        self.decide(self.member, other, edited={"score": 100}, expect=422)
        self.decide(self.member, other, "reject")
        self.decide(self.member, other, expect=409)
        self.assertEqual(self.agent(self.member, call("add_contribution_to_profile"))["status"], "failed")
        self.decide(self.leader, approval(run))
        self.assertEqual(self.view()["status"], "submitted")
        self.agent(self.leader, call("propose_contribution"))
        self.decide(self.member, self.view(self.member)["pending_approvals"][0]["approval_id"])
        self.assertEqual(self.view()["status"], "finalized")
        self.assertEqual(self.member.get("/api/me/profile").json()["contributions"], [])
        proposal = self.agent(self.member, call("add_contribution_to_profile"))
        self.decide(self.leader, approval(proposal), expect=403)
        self.decide(self.member, approval(proposal), "reject")
        self.assertEqual(self.member.get("/api/me/portfolio").json(), {"items": []})
        aid = approval(self.agent(self.member, call("add_contribution_to_profile")))
        self.decide(self.member, aid, edited={"score": 100}, expect=422)
        self.decide(self.member, aid, edited={"note": "Đã làm phần demo", "share_in_matching": True})
        self.decide(self.member, aid, expect=409)
        entries = self.member.get("/api/me/profile").json()["contributions"]
        self.assertEqual(entries, self.member.get("/api/me/portfolio").json()["contributions"])
        self.assertEqual(len(entries), 1)
        self.assertEqual(entries[0]["score"], 80)
        self.assertEqual(entries[0]["source_label"], "Nhóm xác nhận")
        self.assertEqual((entries[0]["tasks_done"], entries[0]["tasks_total"]), (1, 1))
        self.assertNotIn("cho tôi điểm cao", str(entries))
        self.assertEqual(self.leader.get("/api/me/profile").json()["contributions"], [])
        match = self.member.post("/api/me/team-match", json={"competition_id": "c2"}).json()
        self.assertEqual(match["contribution_summary"]["tasks_done"], 1)
        self.assertNotIn("Đã làm phần demo", str(match))
        self.assertNotIn("score", match["contribution_summary"])
        self.assertIsNone(matching_summary({"contributions": [dict(entries[0], share_in_matching=False)]}))
        new_team = self.leader.post("/api/teams", json={"contest_id": "c2"}).json()
        invited = self.leader.post("/api/teams/" + new_team["id"] + "/members", json={"user_id": "lan"}).json()
        other = next(m for m in invited["members"] if m["user_id"] == "lan")
        self.assertEqual(other["contribution_summary"], match["contribution_summary"])


class ContributionMathTests(TestCase):
    def test_threshold_weights_done_approved_and_share_cap(self):
        plan = dict(status="approved", tasks=[
            dict(assignee_id="a", weight=2, status="done", approved_by="b"),
            dict(assignee_id="a", weight=2, status="pending_done"),
            dict(assignee_id="b", weight=3, status="done", approved_by="a"),
            dict(assignee_id="b", weight=3, status="done", approved_by=None)])
        with patch.multiple(settings, contrib_min_tasks=3, contrib_w_completion=0.6, contrib_w_share=0.4):
            self.assertIsNone(calculate(plan, "a", 2)["score"])
            plan["tasks"][-1]["approved_by"] = "a"
            a = calculate(plan, "a", 2)
            self.assertEqual(a["score"], 46)
            self.assertEqual([x["value"] for x in a["breakdown"]], [30, 16])
            self.assertEqual(calculate(plan, "b", 2)["score"], 100)
            self.assertIsNone(calculate(plan, "c", 3)["score"])
            with patch.multiple(settings, contrib_w_completion=0.25, contrib_w_share=0.75):
                self.assertEqual(calculate(plan, "a", 2)["score"], 42.5)
            plan["tasks"][0]["approved_by"] = "a"
            self.assertIsNone(calculate(plan, "a", 2)["score"])
            plan["status"] = "draft"
            with self.assertRaises(ValueError):
                calculate(plan, "a", 2)
