"""Unit tests for account registration, password policy, scrypt hashing, OTP verify, and password reset."""
from unittest import TestCase
from unittest.mock import patch

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.pool import StaticPool

from backend.auth import hash_password, verify_password
from backend.db import settings
from backend.main import app
from backend.security import windows
from backend.seed import seed


class AuthTests(TestCase):
    def setUp(self):
        windows.clear()
        self.addCleanup(windows.clear)
        self.engine = create_engine(
            "sqlite://",
            poolclass=StaticPool,
            connect_args={"check_same_thread": False},
        )
        self.addCleanup(self.engine.dispose)
        seed(self.engine)
        self.enterContext(patch("backend.main.engine", self.engine))
        self.enterContext(patch.object(settings, "rate_limit_per_minute", 200))
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def test_scrypt_hashing_and_salting(self):
        h1 = hash_password("Hustly@2026")
        h2 = hash_password("Hustly@2026")
        self.assertNotEqual(h1, h2)  # unique random salt
        self.assertTrue(h1.startswith("scrypt$"))
        self.assertTrue(verify_password("Hustly@2026", h1))
        self.assertFalse(verify_password("Wrong@2026", h1))

    def test_password_policy_enforced(self):
        for bad in ("short1!", "lowercase1!", "UPPERCASE1!", "NoDigits!!", "NoSpecial123"):
            r = self.client.post("/api/auth/register", json={
                "name": "Tester", "email": "test@hustly.vn", "password": bad
            })
            self.assertEqual(r.status_code, 422, f"Expected 422 for {bad}")

    def test_register_verify_login_reset_and_self_cv(self):
        sent_otps = []

        def fake_send(to_email, code, *, purpose):
            sent_otps.append((to_email, code, purpose))
            return {"delivery": "email"}

        with patch("backend.auth.send_email_otp", side_effect=fake_send):
            # 1. Register (API must NOT leak OTP in response body)
            reg = self.client.post("/api/auth/register", json={
                "name": "Nguyễn Thị A", "email": "userA@hustly.vn", "password": "Strong@123"
            })
            self.assertEqual(reg.status_code, 200, reg.text)
            self.assertNotIn("dev_otp_preview", reg.json())
            otp = sent_otps[-1][1]
            self.assertEqual(len(otp), 6)

            # 2. Cannot login before verifying email
            unverified = self.client.post("/api/auth/login", json={
                "email": "userA@hustly.vn", "password": "Strong@123"
            })
            self.assertEqual(unverified.status_code, 403)

            # 3. Verify email -> auto login
            ver = self.client.post("/api/auth/verify-email", json={
                "email": "userA@hustly.vn", "code": otp
            })
            self.assertEqual(ver.status_code, 200, ver.text)
            self.assertTrue(ver.json()["verified"])

            # 4. Create team and upload OWN CV as member/lead
            team = self.client.post("/api/teams", json={"contest_id": "c1"}).json()
            up = self.client.post(
                f"/api/teams/{team['id']}/members/me/cv",
                files={"file": ("my_cv.txt", b"Python FastAPI SQL")},
            )
            self.assertEqual(up.status_code, 204, up.text)

            # 5. Forgot password & reset password
            fp = self.client.post("/api/auth/forgot-password", json={"email": "userA@hustly.vn"})
            self.assertEqual(fp.status_code, 200, fp.text)
            self.assertNotIn("dev_otp_preview", fp.json())
            reset_otp = sent_otps[-1][1]

            rp = self.client.post("/api/auth/reset-password", json={
                "email": "userA@hustly.vn", "code": reset_otp, "new_password": "NewPass@456"
            })
            self.assertEqual(rp.status_code, 200, rp.text)

            # 6. Old password fails, new password succeeds
            old_login = self.client.post("/api/auth/login", json={
                "email": "userA@hustly.vn", "password": "Strong@123"
            })
            self.assertEqual(old_login.status_code, 401)
            new_login = self.client.post("/api/auth/login", json={
                "email": "userA@hustly.vn", "password": "NewPass@456"
            })
            self.assertEqual(new_login.status_code, 200, new_login.text)

    def test_account_state_and_submitted_team_history_persist_across_logout(self):
        from sqlalchemy.orm import Session
        from sqlalchemy.orm.attributes import flag_modified
        from backend.db import Workspace

        sent_otps = []

        def fake_send(to_email, code, *, purpose):
            sent_otps.append((to_email, code, purpose))
            return {"delivery": "email"}

        with patch("backend.auth.send_email_otp", side_effect=fake_send):
            self.client.post("/api/auth/register", json={
                "name": "Trần Văn Persist", "email": "persist@hustly.vn", "password": "Strong@123"
            })
            otp = sent_otps[-1][1]
            self.client.post("/api/auth/verify-email", json={"email": "persist@hustly.vn", "code": otp})

            # Update profile with custom domain + skillset
            prof_upd = self.client.put("/api/me/profile", json={
                "name": "Trần Văn Persist",
                "bio": "Thích làm AI & Backend",
                "tribe": "Hustly Builder",
                "school": "UEH",
                "province": "TP.HCM",
                "dob": "2004-05-01",
                "gender": "Nam",
                "domains": ["AI", "Cybersecurity"],
                "skillset": ["Python", "SQL"],
            })
            self.assertEqual(prof_upd.status_code, 200, prof_upd.text)

            # Simulate linked GitHub & consent saved into Workspace + synced
            with Session(self.engine) as db:
                ws = db.query(Workspace).first()
                ws.state["github_connected"] = {"username": "persist-dev", "profile_url": "https://github.com/persist-dev"}
                ws.state["github_repos"] = [{"name": "demo-repo", "summary": "FastAPI demo", "url": "https://github.com/persist-dev/demo-repo"}]
                ws.state["consent_flags"] = {"read_cv": True, "read_github": True}
                ws.state["user"]["consent"] = True
                flag_modified(ws, "state")
                from backend.main import sync_account_state
                sync_account_state(db, ws)
                db.commit()

            # Create team, approve plan, submit competition
            team = self.client.post("/api/teams", json={"contest_id": "c1"}).json()
            tid = team["id"]
            uid_val = prof_upd.json()["id"]
            with Session(self.engine) as db:
                from backend.db import Team as TeamRow
                trow = db.get(TeamRow, tid)
                trow.status = "working"
                trow.state["plans"] = [{
                    "id": "p1",
                    "team_id": tid,
                    "version": 1,
                    "status": "approved",
                    "tasks": [{
                        "id": "T1",
                        "title": "Build API",
                        "description": "FastAPI endpoint",
                        "skill_codes": ["api"],
                        "assignee_id": uid_val,
                        "weight": 10,
                        "status": "done",
                        "approved_by": uid_val,
                    }],
                }]
                flag_modified(trow, "state")
                db.commit()

            sub = self.client.post(f"/api/teams/{tid}/submit", json={"submission_link": "https://github.com/persist-dev/demo-repo"})
            self.assertEqual(sub.status_code, 200, sub.text)

            # Verify submitted competition appears immediately in competitions_history
            before_logout = self.client.get("/api/me/profile").json()
            self.assertTrue(any(h.get("team_id") == tid for h in before_logout["competitions_history"]))

            # Logout!
            self.assertEqual(self.client.post("/api/auth/logout").status_code, 204)

            # Login again!
            relogin = self.client.post("/api/auth/login", json={
                "email": "persist@hustly.vn", "password": "Strong@123"
            })
            self.assertEqual(relogin.status_code, 200, relogin.text)

            after_login = self.client.get("/api/me/profile").json()
            self.assertEqual(after_login["bio"], "Thích làm AI & Backend")
            self.assertIn("Cybersecurity", after_login["domains"])
            self.assertEqual(after_login["github_connected"]["username"], "persist-dev")
            self.assertTrue(after_login["consent"]["read_github"])
            self.assertTrue(any(h.get("team_id") == tid for h in after_login["competitions_history"]))

            # Team membership must survive logout & relogin!
            my_teams = self.client.get("/api/teams").json()["items"]
            self.assertEqual(len(my_teams), 1)
            self.assertEqual(my_teams[0]["id"], tid)
            self.assertEqual(my_teams[0]["status"], "submitted")
