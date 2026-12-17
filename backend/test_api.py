from unittest import TestCase
from unittest.mock import patch

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from backend.db import HustlyProfile
from backend.main import app
from backend.seed import read_data, seed


class ApiTests(TestCase):
    def test_health(self):
        self.assertEqual(TestClient(app).get("/health").json(), {"status": "ok"})

    def test_repeat_seed(self):
        engine = create_engine("sqlite://", poolclass=StaticPool,
                               connect_args={"check_same_thread": False})
        seed(engine)
        seed(engine)
        with Session(engine) as db:
            profiles = db.scalars(select(HustlyProfile)).all()
            self.assertEqual(sorted(p.id for p in profiles), ["it", "marketing", "newbie"])
            for row in profiles:
                self.assertNotIn("year", row.data)
                self.assertTrue(row.data["is_mock"])
                self.assertLessEqual(len(row.data["skillset"]), 5)
                self.assertTrue(all(s["source"] == "self" for s in row.data["skills"]))
        with patch("backend.main.engine", engine):
            response = TestClient(app).get("/api/competitions")
        self.assertEqual(response.json(), {"items": read_data("competitions")})

