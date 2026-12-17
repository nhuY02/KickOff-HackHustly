import secrets
from time import time
from typing import Annotated

from fastapi import Depends, FastAPI, Request, Response, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import delete, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified
from starlette.exceptions import HTTPException

from backend import inputs, studies
from backend.db import Competition, DemoProfile, Workspace, engine, settings
from backend.evidence import extract, initial_skills, public_commits, read_cv, set_skill, uid
from backend.scoring import LABELS, ineligible_reason, recommend
from backend.security import COOKIE, PRODUCTION, TTL, digest, error, guard, secure_responses


class SafeJSON(JSONResponse):
    def render(self, content):
        return super().render(content).replace(b"<", b"\\u003c").replace(b">", b"\\u003e")


app = FastAPI(
    title="Hustly Agent", default_response_class=SafeJSON,
    docs_url=None, redoc_url=None, openapi_url=None, swagger_ui_oauth2_redirect_url=None,
)
app.middleware("http")(guard)
app.add_middleware(
    CORSMiddleware, allow_origins=[settings.frontend_origin], allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE"], allow_headers=["Content-Type"],
    expose_headers=["X-Case-Mode", "Retry-After"],
)
# Outermost so CORS preflights and early rejections get the same headers.
app.middleware("http")(secure_responses)


@app.exception_handler(HTTPException)
async def http_error(request, exc):
    detail = {"Not Found": "Không tìm thấy tài nguyên.",
              "Method Not Allowed": "Phương thức không được hỗ trợ."}
    return error(exc.status_code, detail.get(str(exc.detail), str(exc.detail)))


@app.exception_handler(RequestValidationError)
async def invalid(request, exc):
    return error(422, inputs.validation_message(exc.errors()[0]))


@app.exception_handler(SQLAlchemyError)
async def db_error(request, exc):
    return error(503, "Không truy cập được cơ sở dữ liệu.")


def connection():
    with Session(engine, expire_on_commit=False) as db, db.begin():
        yield db


DB = Annotated[Session, Depends(connection, scope="function")]


def current(request: Request, db: DB):
    token = request.cookies.get(COOKIE, "")
    if not token:
        raise HTTPException(401, "Cần đăng nhập.")
    row = db.get(Workspace, digest(token), with_for_update=request.method != "GET")
    if not row or row.expires <= time():
        raise HTTPException(401, "Phiên không hợp lệ.")
    return row


Owner = Annotated[Workspace, Depends(current)]


def consent(owner: Owner):
    if not owner.state["user"]["consent"]:
        raise HTTPException(403, "Cần đồng ý đọc dữ liệu và ghi nhận tương tác.")
    return owner


Consenting = Annotated[Workspace, Depends(consent)]


def save(owner):
    flag_modified(owner, "state")


def catalog(db):
    return [{col.name: getattr(c, col.name) for col in Competition.__table__.columns}
            for c in db.scalars(select(Competition).order_by(Competition.id))]


def require_competition(db, cid):
    competition = db.get(Competition, cid)
    if not competition:
        raise HTTPException(404, "Không tìm thấy cuộc thi.")
    return competition


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/api/competitions")
def competitions(db: DB):
    return {"items": catalog(db)}


@app.post("/api/auth/demo")
def login(body: inputs.Login, request: Request, response: Response, db: DB):
    profile = db.get(DemoProfile, body.profile_id)
    if not profile:
        raise HTTPException(404, "Chưa có hồ sơ mẫu.")
    db.execute(delete(Workspace).where(Workspace.expires <= time()))
    previous = request.cookies.get(COOKIE)
    if previous:
        # A profile change must invalidate the old browser session on the server too.
        old = db.get(Workspace, digest(previous), with_for_update=True)
        if old:
            old.expires = time()
    user = {key: getattr(profile, key) for key in ("id", "name", "year", "interests", "goal", "consent")}
    token = secrets.token_urlsafe(32)
    state = dict(user=user, skills=initial_skills(profile), answers={}, events=[],
                 repos={}, studies={}, evidence={})
    db.add(Workspace(digest=digest(token), expires=time() + TTL, state=state))
    response.set_cookie(COOKIE, token, httponly=True, secure=PRODUCTION,
                        samesite="lax", max_age=TTL, path="/api")
    return {"user": user}


@app.put("/api/me/preferences")
def preferences(body: inputs.Preferences, owner: Owner):
    owner.state["user"].update(body.model_dump())
    if not body.consent:
        owner.state["events"] = []
        owner.state["repos"] = {}
    save(owner)
    return owner.state["user"]


@app.get("/api/me/skills")
def skills(owner: Owner):
    return {"skills": list(owner.state["skills"].values())}


@app.post("/api/me/cv")
def cv(file: UploadFile, owner: Consenting):
    extract(owner.state, read_cv(file), "self")
    save(owner)
    return skills(owner)


@app.post("/api/me/github")
def github(body: inputs.Github, owner: Consenting):
    repos = public_commits(body.username)
    owner.state["repos"] = repos
    for commits in repos.values():
        for commit in commits:
            extract(owner.state, commit["quote"], "github")
    save(owner)
    return skills(owner)


@app.get("/api/me/recommendations")
def recommendations(db: DB, owner: Owner):
    return recommend(catalog(db), owner.state)


@app.post("/api/me/answers")
def answer(body: inputs.Answer, db: DB, owner: Owner):
    state = owner.state
    code = body.skill_code
    if code not in LABELS:
        raise HTTPException(422, "Mã kỹ năng không hợp lệ.")
    q = recommendations(db, owner)["question"]
    if q and q["skill_code"] == code:
        state["answers"][code] = body.answer
    elif state["skills"][code]["status"] == "unknown" or body.answer == "skip":
        raise HTTPException(409, "Câu hỏi đã khóa hoặc không còn phù hợp.")
    # Explicit corrections of existing evidence do not consume another question.
    elif code in state["answers"]:
        state["answers"][code] = body.answer
    if body.answer != "skip":
        label = {"done": "Đã làm thực tế", "learning": "Mới học", "no": "Chưa"}[body.answer]
        level = {"done": "used_in_project", "learning": "mentioned", "no": None}[body.answer]
        set_skill(state, code, f"{label}: {LABELS[code]}", "self", level,
                  "no" if body.answer == "no" else "yes", force=True)
    save(owner)
    return recommendations(db, owner)


@app.post("/api/me/events", status_code=204)
def event(body: inputs.Event, db: DB, owner: Consenting):
    competition = require_competition(db, body.competition_id)
    now = time()
    if body.type == "register":
        reason = ineligible_reason(competition.eligible_years, competition.deadline,
                                   owner.state["user"]["year"], now)
        if reason:
            raise HTTPException(409, reason)
    owner.state["events"].append(dict(at=now, **body.model_dump()))
    owner.state["events"] = owner.state["events"][-500:]
    save(owner)


@app.post("/api/me/case-studies")
def draft(body: inputs.Draft, response: Response, db: DB, owner: Consenting):
    require_competition(db, body.competition_id)
    evidence = studies.collect(body, owner.state)
    owner.state["evidence"].update(evidence)
    save(owner)
    db.flush()
    db.refresh(owner)
    originals = {key: owner.state["evidence"][key] for key in evidence}
    study, fallback = studies.write_study(body.competition_id, originals)
    response.headers["X-Case-Mode"] = "template" if fallback else "llm"
    owner.state["studies"][study["id"]] = study
    save(owner)
    return study


@app.put("/api/me/case-studies/{study_id}")
def edit(study_id: str, body: inputs.Update, owner: Owner):
    study = owner.state["studies"].get(study_id)
    if not study:
        raise HTTPException(404, "Không tìm thấy bản nháp.")
    existing = {c["id"]: c for c in study["claims"]}
    claims = []
    for item in body.claims:
        claim = existing.pop(item.id, None)
        if not claim:
            raise HTTPException(422, "Nhận định không hợp lệ.")
        if item.text != claim["text"]:
            key = uid()
            owner.state["evidence"][key] = dict(source="self", quote=item.text)
            claim.update(text=item.text, source="self", evidence_ids=[key])
        claims.append(claim)
    study.update(approved=body.approved, claims=claims, tech_stack=studies.stack(claims))
    save(owner)
    return study


@app.get("/api/me/portfolio")
def portfolio(owner: Owner):
    return {"items": [s for s in owner.state["studies"].values() if s["approved"]]}


@app.delete("/api/me/data", status_code=204)
def erase(response: Response, db: DB, owner: Owner):
    db.delete(owner)
    response.delete_cookie(COOKIE, path="/api", secure=PRODUCTION, httponly=True, samesite="lax")


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=settings.app_port, access_log=False,
                server_header=False, proxy_headers=False)
