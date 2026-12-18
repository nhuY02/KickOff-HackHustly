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
