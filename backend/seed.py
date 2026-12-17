import json

from sqlalchemy.orm import Session

from backend.db import ROOT, Base, Competition, DemoProfile, HustlyProfile, engine


def read_data(name):
    return json.loads((ROOT / "data" / f"{name}.json").read_text(encoding="utf-8-sig"))


def seed(bind=engine):
    labels = read_data("skills")
    profiles = read_data("hustly_profiles")
    if sorted(p["id"] for p in profiles) != ["it", "marketing", "newbie"]:
        raise ValueError("Hồ sơ mẫu chưa đúng hợp đồng")
    Base.metadata.create_all(bind)
    with Session(bind) as db, db.begin():
        competitions = read_data("competitions")
        ids = {c["id"] for c in competitions}
        if not 8 <= len(ids) <= 10 or len(ids) != len(competitions):
            raise ValueError("Cần 8–10 cuộc thi khác nhau")
        for item in competitions:
            if not item["is_mock"] or set(item["required_skills"]) - labels.keys():
                raise ValueError(item["id"])
            db.merge(Competition(**item))
        for profile in profiles:
            codes = profile["skillset"]
            if (not profile["is_mock"] or "year" in profile or len(codes) > 5
                    or len(set(codes)) != len(codes) or set(codes) - labels.keys()
                    or codes != [s["code"] for s in profile["skills"]]
                    or set(profile["participated"] + profile["organized"]) - ids):
                raise ValueError(profile["id"])
            for skill in profile["skills"]:
                if (labels[skill["code"]] != skill["label"] or skill["source"] != "self"
                        or not skill["evidence"] or not all(e["quote"] for e in skill["evidence"])):
                    raise ValueError(profile["id"])
            db.merge(HustlyProfile(id=profile["id"], data=profile))
        for profile in read_data("profiles"):
            for skill in profile["skills"]:
                if labels[skill["code"]] != skill["label"] or not skill["evidence"]:
                    raise ValueError(profile["id"])
            db.merge(DemoProfile(**profile))


if __name__ == "__main__":
    seed()

