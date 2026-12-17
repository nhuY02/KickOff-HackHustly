from unittest import TestCase
from unittest.mock import patch

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.pool import StaticPool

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
        with patch("backend.main.engine", engine):
            response = TestClient(app).get("/api/competitions")
        self.assertEqual(response.json(), {"items": read_data("competitions")})

