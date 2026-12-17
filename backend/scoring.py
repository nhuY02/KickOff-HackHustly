from datetime import datetime
from math import log2, tanh
from time import time

from backend.db import settings
from backend.seed import read_data

LABELS = read_data("skills")
OPPORTUNITIES = read_data("opportunities")
SOURCE = {"self": .4, "github": .7, "organizer": 1}
LEVEL = {"mentioned": .5, "used_in_project": .85, "verified": 1}
EVENT = {"register": 5, "save": 3, "view": 1, "dismiss": -3}


def normalize(weights):
    total = sum(weights)
    if total:
        return [w / total for w in weights]
    return [1 / len(weights)] * len(weights) if weights else []


def entropy(probabilities):
    return -sum(p * log2(p) for p in probabilities if p > 0)


def posterior(prior, required, yes, epsilon):
    weights = [p * (1 - epsilon if needs == yes else epsilon)
               for p, needs in zip(prior, required, strict=True)]
    return sum(weights), normalize(weights)


def gain(scores, required, epsilon=.1):
    prior = normalize(scores)
    expected = 0
    for yes in (True, False):
        probability, updated = posterior(prior, required, yes, epsilon)
        expected += probability * entropy(updated)
    return max(0, entropy(prior) - expected)


def question(items, answers):
    eligible = [r for r in items if r["eligible"]]
    if len(eligible) < 2 or len(answers) >= settings.max_questions:
        return None
    candidates = {code for r in eligible for code in r["unknown"]} - answers.keys()
    if not candidates:
        return None

    def needs(code):
        return [code in r["competition"]["required_skills"] for r in eligible]

    eps = settings.answer_noise_epsilon
    prior = normalize([r["score"] for r in eligible])
    for code, answer in answers.items():
        if answer != "skip":
            mass, updated = posterior(prior, needs(code), answer != "no", eps)
            if mass:
                prior = updated
    best, code = max((gain(prior, needs(c), eps), c) for c in candidates)
    if best < settings.min_info_gain:
        return None
    return dict(skill_code=code, text=f"Bạn đã thực hành kỹ năng {LABELS[code]} chưa?",
                gain=round(best, 6), asked_count=len(answers) + 1)


def behavior(events, cid, now):
    value = sum(EVENT[e["type"]] * .5 ** ((now - e["at"]) / (30 * 86400))
                for e in events if e["competition_id"] == cid)
    return 50 + 50 * tanh(value / 5)


def ineligible_reason(years, deadline, year, now):
    if year not in years:
        return "Không thuộc năm học được phép tham gia."
    if datetime.fromisoformat(deadline).timestamp() <= now:
        return "Đã hết hạn đăng ký."
    return None


def evaluate(c, state, now):
    user = state["user"]
    reason = ineligible_reason(c["eligible_years"], c["deadline"], user["year"], now)
    result = dict(competition=c, eligible=False, ineligible_reason=reason, score=None,
                  readiness=None, confidence="low", breakdown=[], strengths=[],
                  missing=[], unknown=[], suggestions=[])
    if reason:
        return result

    required = c["required_skills"]
    total = 0
    for code in required:
        skill = state["skills"][code]
        weight = 0
        if skill["status"] == "yes":
            result["strengths"].append(code)
            weight = SOURCE[skill["source"]] * LEVEL[skill["level"]]
            reason = (f'{skill["source"]} ({SOURCE[skill["source"]]}) × '
                      f'{skill["level"]} ({LEVEL[skill["level"]]})')
        elif skill["status"] == "no":
            result["missing"].append(code)
            reason = "Đã xác nhận chưa có kỹ năng"
            result["suggestions"].append(f"Luyện {LABELS[code]} qua một dự án nhỏ.")
        else:
            result["unknown"].append(code)
            reason = "Chưa có bằng chứng"
            result["suggestions"].append(f"Bổ sung minh chứng về {LABELS[code]}.")
        # Round cumulative totals so the displayed parts sum to the exact rounded score.
        previous = round(total, 2)
        total += 100 * weight / len(required)
        points = round(round(total, 2) - previous, 2)
        result["breakdown"].append(dict(skill_code=code, points=points, reason=reason))
    readiness = min(100, round(total, 2))
    unknown = len(result["unknown"])
    low = unknown and (unknown * 2 >= len(required) or len(state["answers"]) >= settings.max_questions)
    confidence = "low" if low else "medium" if unknown else "high"
    tags = set(c["tags"])
    interest = 100 * len(tags.intersection(user["interests"])) / len(tags)
    flags = OPPORTUNITIES.get(c["id"], [])
    goal = user["goal"]
    preference = None
    if goal == "experience" and user["year"] <= 2:
        preference = 100 if "beginner" in flags else 0 if "challenge" in flags else 50
        if "challenge" in flags:
            result["suggestions"].insert(0, "Thử thách")
    elif goal == "career" and user["year"] >= 4:
        preference = 100 if "career" in flags else 0
        if preference:
            result["suggestions"].insert(0, "Có cơ hội thực tập (giả lập).")
    elif goal == "certificate":
        preference = 100 if "certificate" in flags else 0
    elif goal == "prize":
        preference = 100 if c["prize"] else 0
    if preference is not None:
        interest = .7 * interest + .3 * preference
    events = state["events"] if user["consent"] else []
    if events:
        score = .5 * readiness + .3 * interest + .2 * behavior(events, c["id"], now)
    else:
        score = .625 * readiness + .375 * interest
    result.update(eligible=True, readiness=readiness, score=round(score, 2), confidence=confidence)
    return result


def recommend(competitions, state):
    now = time()
    items = [evaluate(c, state, now) for c in competitions]
    items.sort(key=lambda r: (r["eligible"], r["score"] or 0), reverse=True)
    return dict(items=items, question=question(items, state["answers"]))
