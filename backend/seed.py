import json

from sqlalchemy.orm import Session

from backend.db import ROOT, Base, Competition, DemoProfile, engine


def read_data(name):
    return json.loads((ROOT / "data" / f"{name}.json").read_text(encoding="utf-8-sig"))


def seed(bind=engine):
    labels = read_data("skills")
    Base.metadata.create_all(bind)
    with Session(bind) as db, db.begin():
        for item in read_data("competitions"):
            if not item["is_mock"] or set(item["required_skills"]) - labels.keys():
                raise ValueError(item["id"])
            db.merge(Competition(**item))
        for profile in read_data("profiles"):
            for skill in profile["skills"]:
                if labels[skill["code"]] != skill["label"] or not skill["evidence"]:
                    raise ValueError(profile["id"])
            db.merge(DemoProfile(**profile))


if __name__ == "__main__":
    seed()

