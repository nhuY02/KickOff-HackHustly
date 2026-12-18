"""Checks corresponding to C2 and C6 of the QA rubric."""
from unittest import TestCase
from unittest.mock import patch

from fastapi.testclient import TestClient

from backend.db import settings
from backend.main import app
from backend.security import windows


class SecurityTests(TestCase):
    def setUp(self):
        windows.clear()
        self.addCleanup(windows.clear)
        self.client = TestClient(app)

    def test_no_public_api_documentation(self):
        for url in ("/docs", "/docs/", "/docs/oauth2-redirect", "/redoc",
                    "/openapi.json", "/api/docs", "/api/openapi.json"):
            with self.subTest(url=url):
                res = self.client.get(url, follow_redirects=False)
                self.assertEqual(res.status_code, 404)
                self.assertEqual(set(res.json()), {"error"})
                self.assertNotIn("Hustly Agent", res.text)

    def test_security_headers_on_success_error_preflight_and_limit(self):
        url = "/api/me/skills"
        replies = [
            self.client.get("/health"),
            self.client.get(url),
            self.client.get(url, headers={"Origin": "https://other.test"}),
            self.client.get("/docs"),
            self.client.options(url, headers={"Origin": settings.frontend_origin,
                                              "Access-Control-Request-Method": "GET"}),
        ]
        with patch.object(settings, "rate_limit_per_minute", 1):
            replies.append(self.client.get(url))
        self.assertEqual([r.status_code for r in replies], [200, 401, 403, 404, 200, 429])
        for res in replies:
            self.assertEqual(res.headers["Cache-Control"], "no-store")
            self.assertEqual(res.headers["X-Content-Type-Options"], "nosniff")
            self.assertEqual(res.headers["X-Frame-Options"], "DENY")
            self.assertEqual(res.headers["Referrer-Policy"], "no-referrer")
            self.assertIn("frame-ancestors 'none'", res.headers["Content-Security-Policy"])
            self.assertNotIn("Strict-Transport-Security", res.headers)
        tls = TestClient(app, base_url="https://testserver").get("/health")
        self.assertIn("max-age=", tls.headers["Strict-Transport-Security"])

    def test_login_limit_and_reset(self):
        def invalid_login():
            return self.client.post("/api/auth/demo", json={"profile_id": "absent"})

        with patch("backend.security.monotonic", return_value=100) as clock:
            replies = [invalid_login() for _ in range(8)]
            self.assertEqual([r.status_code for r in replies], [422] * 5 + [429] * 3)
            self.assertEqual(replies[-1].headers["Retry-After"], "60")
            self.assertEqual(self.client.get("/api/me/portfolio").status_code, 401)
            clock.return_value = 160
            self.assertEqual(invalid_login().status_code, 422)

    def test_hsts_when_tls_terminates_upstream_in_production(self):
        with patch("backend.security.PRODUCTION", True):
            self.assertEqual(self.client.get("/docs").headers["Strict-Transport-Security"],
                             "max-age=31536000")

    def test_all_private_routes_require_session(self):
        routes = [r for r in app.routes if r.path.startswith(("/api/me/", "/api/agent/", "/api/teams"))]
        self.assertEqual(len(routes), 50)
        for route in routes:
            windows.clear()
            with self.subTest(path=route.path):
                path = (
                    route.path.replace("{study_id}", "unknown")
                    .replace("{run_id}", "unknown")
                    .replace("{approval_id}", "unknown")
                    .replace("{match_id}", "unknown")
                    .replace("{team_id}", "unknown")
                    .replace("{user_id}", "unknown")
                )
                res = self.client.request(next(iter(route.methods)), path)
                self.assertEqual(res.status_code, 401)
                self.assertEqual(res.json()["error"]["code"], "401")

    def test_error_hides_exception_and_preserves_security_headers(self):
        with patch("backend.main.catalog", side_effect=RuntimeError("private text")), \
                self.assertLogs("backend.security", level="ERROR") as logs:
            res = self.client.get("/api/competitions")
        self.assertEqual(res.status_code, 500)
        self.assertEqual(res.json()["error"]["code"], "500")
        self.assertEqual(res.headers["X-Frame-Options"], "DENY")
        self.assertNotIn("private text", res.text + str(logs.output))
