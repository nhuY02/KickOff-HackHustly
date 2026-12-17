"""Exercise the local deployment with disposable demo sessions."""

from argparse import ArgumentParser
from contextlib import ExitStack

import httpx


def check_public_surface():
    with httpx.Client(base_url="http://127.0.0.1:8000", trust_env=False, timeout=5) as client:
        for path, expected in (("/health", 200), ("/docs", 404), ("/docs/oauth2-redirect", 404),
                               ("/redoc", 404), ("/openapi.json", 404), ("/api/me/skills", 401)):
            res = client.get(path)
            assert res.status_code == expected, (path, res.status_code)
            assert res.headers["x-frame-options"] == "DENY"
            assert res.headers["referrer-policy"] == "no-referrer"
            assert res.headers["x-content-type-options"] == "nosniff"
            assert "frame-ancestors 'none'" in res.headers["content-security-policy"]
            assert "server" not in res.headers
            print(path, res.status_code)


def main():
    parser = ArgumentParser()
    parser.add_argument("--live-llm", action="store_true",
                        help="Allow the local API to use configured model credits with a synthetic sample.")
    args = parser.parse_args()
    check_public_surface()
    with ExitStack() as stack:
        def login():
            client = stack.enter_context(httpx.Client(base_url="http://localhost:8000/api/",
                                                       trust_env=False, timeout=10,
                                                       headers={"Origin": "http://localhost:5173"}))
            res = client.post("auth/demo", json={"profile_id": "newbie"}).raise_for_status()
            stack.callback(lambda: client.delete("me/data").raise_for_status())
            assert res.headers["access-control-allow-credentials"] == "true"
            return client

        a, b = login(), login()
        assert b.post("me/events", json=dict(competition_id="c1", type="save")).status_code == 403
        assert len(a.get("competitions").raise_for_status().json()["items"]) == 8
        a.put("me/preferences", json=dict(consent=True, interests=["ai"],
                                          goal="experience")).raise_for_status()
        q = a.get("me/recommendations").raise_for_status().json()["question"]
        if q:
            print("Question", q["skill_code"], q["gain"])
            a.post("me/answers", json=dict(skill_code=q["skill_code"], answer="done")).raise_for_status()
        else:
            print("No adaptive question available for the current date and catalog")
        assert a.post("me/events", json=dict(competition_id="c2", type="register")).status_code == 409
        a.post("me/events", json=dict(competition_id="c1", type="save")).raise_for_status()
        a.post("me/cv", files={"file": ("cv.txt", b"Python SQL")}).raise_for_status()
        assert a.get("me/skills").raise_for_status().json() != b.get("me/skills").raise_for_status().json()
        if not args.live_llm:
            print("OK (case study covered by offline tests, skipped on the running server)")
            return
        res = a.post("me/case-studies", timeout=200, json=dict(competition_id="c1",
                     experience="Xây API bán hàng")).raise_for_status()
        draft = res.json()
        print("Draft", res.headers["x-case-mode"])
        assert len(draft["claims"]) == 1
        assert draft["claims"][0]["text"] in ("Xây API bán hàng", "Kinh nghiệm: Xây API bán hàng")
        assert not a.get("me/portfolio").json()["items"]
        path = "me/case-studies/" + draft["id"]
        payload = dict(approved=True, claims=[dict(id=c["id"], text=c["text"]) for c in draft["claims"]])
        assert b.put(path, json=payload).status_code == 404
        a.put(path, json=payload).raise_for_status()
        assert a.get("me/portfolio").json()["items"][0]["approved"]
        assert not b.get("me/portfolio").json()["items"]
        if res.headers["x-case-mode"] != "llm":
            raise RuntimeError("The local fallback worked but the live check was not completed.")
    print("OK")


if __name__ == "__main__":
    main()
