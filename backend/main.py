import asyncio
import json
import secrets
from time import time
from typing import Annotated

from fastapi import Depends, FastAPI, Request, Response, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified
from starlette.exceptions import HTTPException

from backend import agent, contributions, inputs, studies, team_tools, teams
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


PROFILE_ALIAS = {"it": "minh", "marketing": "lan", "newbie": "newbie", "minh": "minh", "lan": "lan"}


@app.post("/api/auth/demo")
def login(body: inputs.Login, request: Request, response: Response, db: DB):
    profile = db.get(DemoProfile, PROFILE_ALIAS[body.profile_id])
    if not profile:
        raise HTTPException(404, "Chưa có hồ sơ mẫu.")
    now = time()
    for expired in db.scalars(select(Workspace).where(Workspace.expires <= now).with_for_update()):
        teams.erase_memberships(db, expired)
        db.delete(expired)
    previous = request.cookies.get(COOKIE)
    if previous:
        # A profile change must invalidate the old browser session on the server too.
        old = db.get(Workspace, digest(previous), with_for_update=True)
        if old:
            teams.erase_memberships(db, old)
            old.expires = time()
    user = {key: getattr(profile, key) for key in ("id", "name", "year", "interests", "goal", "consent")}
    token = secrets.token_urlsafe(32)
    state = dict(user=user, skills=initial_skills(profile), answers={}, events=[],
                 repos={}, studies={}, evidence={}, team_invite_id=uid())
    agent.ensure_agent_state(state)
    db.add(Workspace(digest=digest(token), expires=time() + TTL, state=state))
    response.set_cookie(COOKIE, token, httponly=True, secure=PRODUCTION,
                        samesite="lax", max_age=TTL, path="/api")
    return {"user": user}


@app.get("/api/me/profile")
def me_profile(owner: Owner):
    return {**agent.build_profile_view(owner.state), "team_invite_id": owner.state.get("team_invite_id")}


@app.put("/api/me/consent", status_code=204)
def me_consent(body: inputs.ConsentUpdate, owner: Owner, db: DB):
    agent.ensure_agent_state(owner.state)
    owner.state["consent_flags"] = {"read_cv": body.read_cv, "read_github": body.read_github}
    owner.state["user"]["consent"] = bool(body.read_cv or body.read_github)
    if not body.read_github:
        owner.state["repos"] = {}
        for team in teams.memberships(db, owner):
            ctx = teams.WorkspaceTeam(db, owner, team.id)
            ctx.forget_analysis(ctx.actor)
    save(owner)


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


@app.post("/api/agent/runs")
def start_agent_run(body: inputs.AgentRunRequest, db: DB, owner: Owner):
    team = teams.for_agent(db, owner, body.message)
    run = agent.run_agent(body.message, owner.state, catalog(db), team=team)
    save(owner)
    return run


@app.get("/api/agent/runs/{run_id}")
def get_agent_run(run_id: str, owner: Owner, db: DB):
    if run_id.startswith("tr-"):
        teams.enabled()
        return teams.WorkspaceTeam(db, owner, run_id.split("-")[1], lock=False).get_run(run_id)
    agent.ensure_agent_state(owner.state)
    run = owner.state["runs"].get(run_id)
    if not run:
        raise HTTPException(404, "Không tìm thấy phiên chạy Agent.")
    return run


@app.post("/api/agent/runs/{run_id}/answer")
def answer_agent_run(run_id: str, body: inputs.Answer, db: DB, owner: Owner):
    run = agent.answer_question_in_run(run_id, body.skill_code, body.answer, owner.state, catalog(db))
    save(owner)
    return run


@app.post("/api/agent/runs/{run_id}/answer/stream")
async def answer_agent_run_stream(run_id: str, body: inputs.Answer, db: DB, owner: Owner):
    """SSE stream so answering a question visibly streams processing steps before returning updated cards."""
    run = agent.answer_question_in_run(run_id, body.skill_code, body.answer, owner.state, catalog(db))
    save(owner)
    label = LABELS.get(body.skill_code, body.skill_code)

    async def event_gen():
        stages = [
            {"tool": "match_profile", "message": f"Đang cập nhật kỹ năng {label} vào hồ sơ..."},
            {"tool": "match_profile", "message": "Đang tính lại độ phù hợp và độ sẵn sàng các cuộc thi..."},
            {"tool": "select_question", "message": "Đang kiểm tra xem còn thông tin nào cần làm rõ..."},
        ]
        for st in stages:
            yield f"event: step\ndata: {json.dumps(st, ensure_ascii=False)}\n\n"
            await asyncio.sleep(0.42)
        yield f"event: result\ndata: {json.dumps(run, ensure_ascii=False)}\n\n"

    return StreamingResponse(
        event_gen(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.post("/api/me/team-match")
def request_team_match(body: inputs.TeamMatchRequest, db: DB, owner: Owner):
    record = agent.create_team_match(body.competition_id, owner.state, catalog(db))
    save(owner)
    return record


@app.post("/api/me/team-match/{match_id}/join")
def confirm_join_team(match_id: str, owner: Owner):
    agent.ensure_agent_state(owner.state)
    match = next((m for m in owner.state["team_matches"] if m["id"] == match_id), None)
    if not match:
        raise HTTPException(404, "Không tìm thấy gợi ý ghép đội.")
    # Enforce 1 team per competition (user may join teams across multiple different competitions)
    conflict = next(
        (
            m
            for m in owner.state["team_matches"]
            if m["id"] != match_id
            and m.get("joined")
            and m.get("competition_id") == match["competition_id"]
        ),
        None,
    )
    if conflict:
        raise HTTPException(
            409,
            "Bạn đã tham gia một đội ở cuộc thi này. Hãy rời đội hiện tại trước khi ghép đội mới.",
        )
    match["joined"] = True
    for n in owner.state["notifications"]:
        if n.get("match_id") == match_id:
            n["read"] = True
    save(owner)
    return match


@app.post("/api/me/team-match/{match_id}/leave")
def leave_team(match_id: str, owner: Owner):
    agent.ensure_agent_state(owner.state)
    match = next((m for m in owner.state["team_matches"] if m["id"] == match_id), None)
    if not match:
        raise HTTPException(404, "Không tìm thấy đội thi.")
    match["joined"] = False
    match["status"] = "left"
    owner.state["team_matches"] = [m for m in owner.state["team_matches"] if m["id"] != match_id]
    owner.state["notifications"] = [n for n in owner.state["notifications"] if n.get("match_id") != match_id]
    save(owner)
    return {"ok": True, "competition_id": match["competition_id"]}


@app.get("/api/me/notifications")
def list_notifications(owner: Owner):
    agent.ensure_agent_state(owner.state)
    now = time()
    ready = [n for n in owner.state["notifications"] if n.get("ready_at", 0) <= now]
    matches = [m for m in owner.state["team_matches"] if m.get("ready_at", 0) <= now]
    return {"notifications": ready, "team_matches": matches}


@app.get("/api/me/notifications/stream")
async def stream_notifications(request: Request, db: DB, owner: Owner):
    """Realtime SSE push stream for team-match notifications."""
    token_digest = owner.digest

    async def event_gen():
        yield "event: connected\ndata: {\"ok\": true}\n\n"
        for _ in range(120):
            if await request.is_disconnected():
                break
            with Session(engine) as sdb:
                row = sdb.get(Workspace, token_digest)
                if not row or row.expires <= time():
                    break
                agent.ensure_agent_state(row.state)
                now = time()
                changed = False
                for notif in row.state["notifications"]:
                    if not notif.get("delivered") and notif.get("ready_at", 0) <= now:
                        notif["delivered"] = True
                        changed = True
                        match = next(
                            (m for m in row.state["team_matches"] if m["id"] == notif.get("match_id")),
                            None,
                        )
                        payload = {"notification": notif, "team_match": match}
                        yield f"event: team_match\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"
                if changed:
                    flag_modified(row, "state")
                    sdb.commit()
            await asyncio.sleep(1.0)

    return StreamingResponse(
        event_gen(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.post("/api/agent/approvals/{approval_id}")
def decide_agent_approval(approval_id: str, body: inputs.AgentApprovalDecision, owner: Owner, db: DB):
    if approval_id.startswith("ta-"):
        teams.enabled()
        ctx = teams.WorkspaceTeam(db, owner, approval_id.split("-")[1])
        return team_tools.decide(ctx, approval_id, body.decision, body.edited)
    run = agent.apply_approval(approval_id, body.decision, body.edited, owner.state)
    save(owner)
    return run


@app.get("/api/me/portfolio")
def portfolio(owner: Owner):
    result = {"items": [s for s in owner.state["studies"].values() if s["approved"]]}
    if owner.state.get("contributions"):
        result["contributions"] = owner.state["contributions"]
    return result


@app.delete("/api/me/data", status_code=204)
def erase(response: Response, db: DB, owner: Owner):
    teams.erase_memberships(db, owner)
    db.delete(owner)
    response.delete_cookie(COOKIE, path="/api", secure=PRODUCTION, httponly=True, samesite="lax")


@app.post("/api/teams")
def create_team(body: inputs.CreateTeam, db: DB, owner: Owner):
    return teams.create(db, owner, require_competition(db, body.contest_id)).view()


@app.get("/api/teams/{team_id}")
def get_team(team_id: str, db: DB, owner: Owner):
    teams.enabled()
    return teams.WorkspaceTeam(db, owner, team_id, lock=False).view()


def team_context(team_id: str, db: DB, owner: Owner):
    teams.enabled()
    return teams.WorkspaceTeam(db, owner, team_id)


TeamContext = Annotated[teams.WorkspaceTeam, Depends(team_context)]


@app.post("/api/teams/{team_id}/members")
def invite_member(body: inputs.InviteMember, ctx: TeamContext):
    ctx.invite(PROFILE_ALIAS.get(body.user_id, body.user_id))
    return ctx.view()


@app.put("/api/teams/{team_id}/members/me/consent", status_code=204)
def team_consent(body: inputs.TeamConsent, ctx: TeamContext):
    ctx.consent(body.cv_consent)


@app.post("/api/teams/{team_id}/members/{user_id}/cv", status_code=204)
def team_upload_cv(user_id: str, file: UploadFile, ctx: TeamContext):
    ctx.upload(PROFILE_ALIAS.get(user_id, user_id), file)


@app.post("/api/teams/{team_id}/messages")
def team_message(body: inputs.TeamMessage, ctx: TeamContext):
    if ctx.team.status != "working":
        raise HTTPException(409, "Chỉ báo tiến độ khi nhóm có kế hoạch đang thực hiện.")
    ctx.progress = body.text
    return agent.run_agent("Đối chiếu cập nhật vừa gửi trong ô tiến độ với việc được giao cho tôi.",
                           ctx.owner.state, [], team=ctx)


@app.post("/api/teams/{team_id}/submit")
def team_submit(body: inputs.TeamSubmission, ctx: TeamContext):
    return contributions.submit(ctx, str(body.submission_link))


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=settings.app_port, access_log=False,
                server_header=False, proxy_headers=False)
