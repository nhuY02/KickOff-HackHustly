"""Exercise the local deployment with disposable demo sessions."""

from contextlib import ExitStack

import httpx


def main():
    with ExitStack() as stack:
        def login():
            client = stack.enter_context(httpx.Client(base_url="http://localhost:8000/api/",
                                                       trust_env=False, timeout=10,
                                                       headers={"Origin": "http://localhost:5173"}))
            res = client.post("auth/demo", json={"profile_id": "newbie"}).raise_for_status()
            stack.callback(client.delete, "me/data")
            assert res.headers["access-control-allow-credentials"] == "true"
            return client

        a, b = login(), login()
        assert len(a.get("competitions").raise_for_status().json()["items"]) == 8
        a.put("me/preferences", json=dict(consent=True, interests=["ai"],
                                          goal="experience")).raise_for_status()
        q = a.get("me/recommendations").raise_for_status().json()["question"]
        print("Question", q["skill_code"], q["gain"])
        a.post("me/answers", json=dict(skill_code=q["skill_code"], answer="done")).raise_for_status()
        a.post("me/events", json=dict(competition_id="c1", type="save")).raise_for_status()
        a.post("me/cv", files={"file": ("cv.txt", b"Python SQL")}).raise_for_status()
        assert a.get("me/skills").raise_for_status().json() != b.get("me/skills").raise_for_status().json()
        res = a.post("me/case-studies", json=dict(competition_id="c1",
                     experience="Xây API bán hàng")).raise_for_status()
        draft = res.json()
        print("Draft", res.headers["x-case-mode"])
        assert not a.get("me/portfolio").json()["items"]
        path = "me/case-studies/" + draft["id"]
        payload = dict(approved=True, claims=[dict(id=c["id"], text=c["text"]) for c in draft["claims"]])
        assert b.put(path, json=payload).status_code == 404
        a.put(path, json=payload).raise_for_status()
        assert a.get("me/portfolio").json()["items"][0]["approved"]
        assert not b.get("me/portfolio").json()["items"]
    print("OK")


if __name__ == "__main__":
    main()
