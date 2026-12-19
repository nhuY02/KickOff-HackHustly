import asyncio
from copy import deepcopy
from contextlib import asynccontextmanager
import json
import logging
import secrets
import threading
from time import time
from typing import Annotated, Any

from urllib.parse import urlencode

import httpx
from fastapi import BackgroundTasks, Depends, FastAPI, Request, Response, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, RedirectResponse, StreamingResponse
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, object_session
from sqlalchemy.orm.attributes import flag_modified
from starlette.exceptions import HTTPException

from backend import agent, auth, contributions, inputs, matchmaking, studies, team_chat, team_tools, teams
from backend.db import Account, Competition, DemoProfile, Team, TeamMember, Workspace, engine, settings
from backend.realtime import broker
from backend.evidence import (
    analyze_github,
    extract,
    fetch_github_profile_repos,
    initial_skills,
    public_commits,
    read_cv,
    set_skill,
    uid,
)
from backend.scoring import LABELS, ineligible_reason, recommend
from backend.logging_config import safe_trace, setup_logging
from backend.security import COOKIE, PRODUCTION, TTL, digest, error, guard, secure_responses

setup_logging()
app_logger = logging.getLogger("hustly.app")
cron_logger = logging.getLogger("hustly.cron")
db_logger = logging.getLogger("hustly.db")


class SafeJSON(JSONResponse):
    def render(self, content):
        return super().render(content).replace(b"<", b"\\u003c").replace(b">", b"\\u003e")


async def _periodic_notification_cron():
    """Background cron task: periodically scans active sessions for high-fit competitions & approaching deadlines (deduplicated)."""
    while True:
        try:
            await asyncio.sleep(60)
            with Session(engine, expire_on_commit=False) as sdb, sdb.begin():
                comps = catalog(sdb)
                now = time()
                rows = sdb.scalars(select(Workspace).where(Workspace.expires > now)).all()
                for row in rows:
                    prefs = row.state.get("notification_prefs", {"enabled": True, "frequency": "weekly_2"})
                    if not prefs.get("enabled", True) or prefs.get("frequency") == "off":
                        continue
                    res = agent.scan_competition_notifications(row.state, comps)
                    if res["added_count"] > 0:
                        flag_modified(row, "state")
                        cron_logger.info(
                            "Notification scan added %d item(s) for active session",
                            res["added_count"],
                        )
        except asyncio.CancelledError:
            break
        except Exception as exc:
            # Never crash the background cron loop on transient DB errors
            cron_logger.warning(
                "Notification cron error (%s) at %s",
                type(exc).__name__,
                safe_trace(exc),
            )
            continue


@asynccontextmanager
async def lifespan(_app: FastAPI):
    app_logger.info("Hustly backend starting (env=%s)", settings.app_env)
    task = asyncio.create_task(_periodic_notification_cron())
    try:
        yield
    finally:
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass
        app_logger.info("Hustly backend stopped")


app = FastAPI(
    title="Hustly Agent", default_response_class=SafeJSON, lifespan=lifespan,
    docs_url=None, redoc_url=None, openapi_url=None, swagger_ui_oauth2_redirect_url=None,
)
app.middleware("http")(guard)
app.add_middleware(
    CORSMiddleware, allow_origins=[settings.frontend_origin], allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE"], allow_headers=["Content-Type"],
    expose_headers=["X-Case-Mode", "Retry-After", "X-Request-Id"],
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
    db_logger.error(
        "Database error (%s) on %s %s at %s",
        type(exc).__name__,
        request.method,
        request.url.path,
        safe_trace(exc),
    )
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


def _snapshot_account_state(owner_state: dict[str, Any]) -> dict[str, Any]:
    """Build a complete JSON-safe snapshot of a registered account's persistent state."""
    user_data = owner_state.get("user") if isinstance(owner_state.get("user"), dict) else {}
    return {
        "user": {
            "year": user_data.get("year"),
            "interests": deepcopy(user_data.get("interests", [])),
            "goal": user_data.get("goal", "experience"),
            "consent": bool(user_data.get("consent", False)),
        },
        "profile_meta": deepcopy(owner_state.get("profile_meta", {})),
        "skills": deepcopy(owner_state.get("skills", {})),
        "answers": deepcopy(owner_state.get("answers", {})),
        "events": deepcopy(owner_state.get("events", [])[-500:]),
        "repos": deepcopy(owner_state.get("repos", {})),
        "github_repos": deepcopy(owner_state.get("github_repos", [])),
        "github_connected": deepcopy(owner_state.get("github_connected")),
        "consent_flags": deepcopy(
            owner_state.get("consent_flags", {"read_cv": False, "read_github": False})
        ),
        "studies": deepcopy(owner_state.get("studies", {})),
        "evidence": deepcopy(owner_state.get("evidence", {})),
        "contributions": deepcopy(owner_state.get("contributions", [])),
        "notifications": deepcopy((owner_state.get("notifications") or [])[:50]),
        "notification_prefs": deepcopy(owner_state.get("notification_prefs")),
        "sent_notification_keys": deepcopy((owner_state.get("sent_notification_keys") or [])[-200:]),
        "team_matches": deepcopy((owner_state.get("team_matches") or [])[:30]),
        "goals": deepcopy(owner_state.get("goals", [])),
    }


def sync_account_state(db: Session, owner: Workspace) -> None:
    """Persist a real registered account's Workspace state into PostgreSQL Account.saved_state."""
    uid_val = str((owner.state or {}).get("user", {}).get("id", ""))
    if not uid_val.startswith("acc-"):
        return
    acc = db.get(Account, uid_val)
    if not acc:
        return
    new_name = (
        owner.state.get("profile_meta", {}).get("name")
        or owner.state.get("user", {}).get("name")
        or acc.name
    )
    acc.name = str(new_name)
    acc.saved_state = _snapshot_account_state(owner.state)
    flag_modified(acc, "saved_state")


def backfill_submitted_team_history(db: Session, owner: Workspace) -> None:
    """Ensure every submitted/finalized team this user belongs to appears in competitions_history.
    Does zero DB writes when already synced (prevents deadlocks on parallel GET requests).
    """
    agent.ensure_agent_state(owner.state)
    my_teams = teams.memberships(db, owner)
    changed = False
    for t in my_teams:
        if t.status not in ("submitted", "finalized"):
            continue
        contest = db.get(Competition, t.contest_id)
        if not contest:
            continue
        members = {
            m.user_id: m
            for m in db.scalars(select(TeamMember).where(TeamMember.team_id == t.id))
        }
        if contributions.record_team_history(
            db,
            t,
            contest,
            members,
            only_user_id=owner.state["user"]["id"],
        ):
            changed = True
    if changed:
        save(owner)


def save(owner):
    flag_modified(owner, "state")
    sess = object_session(owner)
    if sess is not None:
        sync_account_state(sess, owner)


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


def _open_session_for_profile(
    db,
    request: Request,
    response: Response,
    profile: DemoProfile,
    *,
    account: Account | None = None,
):
    now = time()
    for expired in db.scalars(select(Workspace).where(Workspace.expires <= now).with_for_update()):
        exp_uid = str((expired.state or {}).get("user", {}).get("id", ""))
        if exp_uid.startswith("acc-"):
            sync_account_state(db, expired)
        else:
            teams.erase_memberships(db, expired)
        db.delete(expired)
    previous = request.cookies.get(COOKIE)
    if previous:
        old = db.get(Workspace, digest(previous), with_for_update=True)
        if old:
            old_uid = str((old.state or {}).get("user", {}).get("id", ""))
            if old_uid.startswith("acc-"):
                sync_account_state(db, old)
            else:
                teams.erase_memberships(db, old)
            old.expires = time()
    user = {key: getattr(profile, key) for key in ("id", "name", "year", "interests", "goal", "consent")}
    if account:
        user["email"] = account.email
        user["auth_type"] = "account"
    token = secrets.token_urlsafe(32)
    new_digest = digest(token)
    if account and isinstance(account.saved_state, dict) and account.saved_state:
        saved = deepcopy(account.saved_state)
        saved_user = saved.get("user") if isinstance(saved.get("user"), dict) else {}
        if saved_user.get("interests"):
            user["interests"] = saved_user["interests"]
        if saved_user.get("goal"):
            user["goal"] = saved_user["goal"]
        if "consent" in saved_user:
            user["consent"] = bool(saved_user["consent"])
        if saved_user.get("year") is not None:
            user["year"] = saved_user["year"]
        state = dict(
            user=user,
            skills=saved.get("skills") or initial_skills(profile),
            answers=saved.get("answers", {}),
            events=saved.get("events", []),
            repos=saved.get("repos", {}),
            github_repos=saved.get("github_repos", []),
            github_connected=saved.get("github_connected"),
            studies=saved.get("studies", {}),
            evidence=saved.get("evidence", {}),
            contributions=saved.get("contributions", []),
            notifications=saved.get("notifications", []),
            sent_notification_keys=saved.get("sent_notification_keys", []),
            team_matches=saved.get("team_matches", []),
            goals=saved.get("goals", []),
            team_invite_id=uid(),
        )
        if saved.get("profile_meta"):
            state["profile_meta"] = saved["profile_meta"]
        if saved.get("consent_flags"):
            state["consent_flags"] = saved["consent_flags"]
        if saved.get("notification_prefs"):
            state["notification_prefs"] = saved["notification_prefs"]
    else:
        state = dict(
            user=user,
            skills=initial_skills(profile),
            answers={},
            events=[],
            repos={},
            studies={},
            evidence={},
            team_invite_id=uid(),
        )
    agent.ensure_agent_state(state)
    new_ws = Workspace(digest=new_digest, expires=time() + TTL, state=state)
    db.add(new_ws)
    db.flush()
    if account:
        # Preserve & re-link all existing team memberships (and their confirmed scores!) to the new session
        for tm in db.scalars(select(TeamMember).where(TeamMember.user_id == account.id)):
            tm.session_digest = new_digest
        backfill_submitted_team_history(db, new_ws)
    response.set_cookie(COOKIE, token, httponly=True, secure=PRODUCTION,
                        samesite="lax", max_age=TTL, path="/api")
    return user


@app.post("/api/auth/demo")
def login(body: inputs.Login, request: Request, response: Response, db: DB):
    profile = db.get(DemoProfile, PROFILE_ALIAS[body.profile_id])
    if not profile:
        raise HTTPException(404, "Chưa có hồ sơ mẫu.")
    user = _open_session_for_profile(db, request, response, profile)
    return {"user": user}


@app.post("/api/auth/register")
def register_account(body: inputs.RegisterInput, db: DB):
    email = auth.normalize_email(body.email)
    auth.validate_password_strength(body.password)
    existing = db.scalar(select(Account).where(Account.email == email))
    if existing and existing.email_verified:
        raise HTTPException(409, "Email này đã được đăng ký. Hãy đăng nhập hoặc chọn Quên mật khẩu.")
    code = auth.generate_otp()
    now = time()
    if existing:
        existing.name = body.name.strip()
        existing.password_hash = auth.hash_password(body.password)
        existing.verify_code_hash = auth.hash_otp(email, code)
        existing.verify_expires = now + auth.OTP_TTL_SECONDS
        account = existing
    else:
        account = Account(
            id=f"acc-{uid()[:12]}",
            email=email,
            name=body.name.strip(),
            password_hash=auth.hash_password(body.password),
            email_verified=False,
            verify_code_hash=auth.hash_otp(email, code),
            verify_expires=now + auth.OTP_TTL_SECONDS,
            created_at=now,
        )
        db.add(account)
    db.flush()
    auth.ensure_account_profile_rows(db, account)
    delivery = auth.send_email_otp(email, code, purpose="verify")
    return {
        "ok": True,
        "email": email,
        "requires_verification": True,
        "delivery": delivery["delivery"],
        "message": "Đã gửi mã xác thực 6 số tới email của bạn. Vui lòng kiểm tra hộp thư (hoặc thư mục Spam).",
    }


@app.post("/api/auth/verify-email")
def verify_email_account(body: inputs.VerifyEmailInput, request: Request, response: Response, db: DB):
    email = auth.normalize_email(body.email)
    account = db.scalar(select(Account).where(Account.email == email))
    if not account:
        raise HTTPException(404, "Không tìm thấy tài khoản với email này.")
    if not auth.verify_otp(email, body.code, account.verify_code_hash, account.verify_expires):
        raise HTTPException(400, "Mã xác thực không đúng hoặc đã hết hạn.")
    account.email_verified = True
    account.verify_code_hash = None
    account.verify_expires = None
    profile = auth.ensure_account_profile_rows(db, account)
    user = _open_session_for_profile(db, request, response, profile, account=account)
    return {"user": user, "verified": True}


@app.post("/api/auth/resend-verification")
def resend_verification(body: inputs.EmailOnlyInput, db: DB):
    email = auth.normalize_email(body.email)
    account = db.scalar(select(Account).where(Account.email == email))
    if not account:
        raise HTTPException(404, "Không tìm thấy tài khoản với email này.")
    if account.email_verified:
        return {"ok": True, "already_verified": True, "message": "Email đã được xác thực trước đó."}
    code = auth.generate_otp()
    account.verify_code_hash = auth.hash_otp(email, code)
    account.verify_expires = time() + auth.OTP_TTL_SECONDS
    delivery = auth.send_email_otp(email, code, purpose="verify")
    return {
        "ok": True,
        "email": email,
        "delivery": delivery["delivery"],
        "message": "Đã gửi lại mã xác thực 6 số tới email của bạn.",
    }


@app.post("/api/auth/login")
def login_account(body: inputs.LoginInput, request: Request, response: Response, db: DB):
    email = auth.normalize_email(body.email)
    account = db.scalar(select(Account).where(Account.email == email))
    if not account or not auth.verify_password(body.password, account.password_hash):
        raise HTTPException(401, "Email hoặc mật khẩu không chính xác.")
    if not account.email_verified:
        raise HTTPException(403, "Email chưa được xác thực. Vui lòng nhập mã OTP xác thực email trước khi đăng nhập.")
    profile = auth.ensure_account_profile_rows(db, account)
    user = _open_session_for_profile(db, request, response, profile, account=account)
    return {"user": user}


@app.post("/api/auth/forgot-password")
def forgot_password(body: inputs.EmailOnlyInput, db: DB):
    email = auth.normalize_email(body.email)
    account = db.scalar(select(Account).where(Account.email == email))
    if not account:
        raise HTTPException(404, "Không tìm thấy tài khoản với email này.")
    code = auth.generate_otp()
    account.reset_code_hash = auth.hash_otp(email, code)
    account.reset_expires = time() + auth.OTP_TTL_SECONDS
    delivery = auth.send_email_otp(email, code, purpose="reset")
    return {
        "ok": True,
        "email": email,
        "delivery": delivery["delivery"],
        "message": "Đã gửi mã đặt lại mật khẩu 6 số tới email của bạn.",
    }


@app.post("/api/auth/reset-password")
def reset_password(body: inputs.ResetPasswordInput, db: DB):
    email = auth.normalize_email(body.email)
    auth.validate_password_strength(body.new_password)
    account = db.scalar(select(Account).where(Account.email == email))
    if not account:
        raise HTTPException(404, "Không tìm thấy tài khoản với email này.")
    if not auth.verify_otp(email, body.code, account.reset_code_hash, account.reset_expires):
        raise HTTPException(400, "Mã đặt lại mật khẩu không đúng hoặc đã hết hạn.")
    account.password_hash = auth.hash_password(body.new_password)
    account.reset_code_hash = None
    account.reset_expires = None
    return {"ok": True, "message": "Đặt lại mật khẩu thành công. Bạn có thể đăng nhập bằng mật khẩu mới."}


@app.post("/api/auth/logout", status_code=204)
def logout_account(request: Request, response: Response, db: DB):
    token = request.cookies.get(COOKIE)
    if token:
        old = db.get(Workspace, digest(token), with_for_update=True)
        if old:
            sync_account_state(db, old)
            old.expires = time()
    response.delete_cookie(COOKIE, path="/api", secure=PRODUCTION, httponly=True, samesite="lax")


@app.get("/api/auth/github/start")
def github_oauth_start(owner: Owner):
    if not settings.github_client_id or not settings.github_client_secret:
        raise HTTPException(
            503,
            "GitHub OAuth chưa được cấu hình trên máy chủ (thiếu GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET).",
        )
    state_token = secrets.token_urlsafe(24)
    owner.state["github_oauth_state"] = {"token": state_token, "expires": time() + 600}
    save(owner)
    params = urlencode({
        "client_id": settings.github_client_id,
        "redirect_uri": settings.github_redirect_uri,
        "scope": "read:user",
        "state": state_token,
    })
    return RedirectResponse(url=f"https://github.com/login/oauth/authorize?{params}", status_code=302)


@app.get("/api/auth/github/callback")
def github_oauth_callback(
    request: Request,
    db: DB,
    code: str | None = None,
    state: str | None = None,
    error_param: str | None = None,
):
    frontend = settings.frontend_origin.rstrip("/")
    if error_param or not code or not state:
        return RedirectResponse(url=f"{frontend}/?github=cancelled", status_code=302)

    token = request.cookies.get(COOKIE, "")
    if not token:
        return RedirectResponse(url=f"{frontend}/?github=session_expired", status_code=302)
    owner = db.get(Workspace, digest(token), with_for_update=True)
    if not owner or owner.expires <= time():
        return RedirectResponse(url=f"{frontend}/?github=session_expired", status_code=302)

    saved_state = owner.state.pop("github_oauth_state", None)
    if (
        not isinstance(saved_state, dict)
        or saved_state.get("expires", 0) <= time()
        or not secrets.compare_digest(str(saved_state.get("token", "")), state)
    ):
        save(owner)
        return RedirectResponse(url=f"{frontend}/?github=invalid_state", status_code=302)

    try:
        with httpx.Client(timeout=10) as client:
            tok_res = client.post(
                "https://github.com/login/oauth/access_token",
                headers={"Accept": "application/json"},
                data={
                    "client_id": settings.github_client_id,
                    "client_secret": settings.github_client_secret,
                    "code": code,
                    "redirect_uri": settings.github_redirect_uri,
                },
            )
            tok_data = tok_res.raise_for_status().json()
            access_token = tok_data.get("access_token")
            if not access_token:
                raise ValueError("Missing access_token")
            user_res = client.get(
                "https://api.github.com/user",
                headers={
                    "Authorization": f"Bearer {access_token}",
                    "Accept": "application/vnd.github+json",
                },
            )
            gh_user = user_res.raise_for_status().json()
            gh_login = str(gh_user.get("login", "")).strip()
            gh_url = str(gh_user.get("html_url") or f"https://github.com/{gh_login}")
            if not gh_login:
                raise ValueError("Missing GitHub login")
    except Exception:
        save(owner)
        return RedirectResponse(url=f"{frontend}/?github=error", status_code=302)

    agent.ensure_agent_state(owner.state)
    owner.state["consent_flags"]["read_github"] = True
    owner.state["user"]["consent"] = True
    owner.state["github_connected"] = {"username": gh_login, "profile_url": gh_url}
    # Update or add GitHub link in profile_meta social links
    links = owner.state["profile_meta"].setdefault("social_links", [])
    updated_link = False
    for lk in links:
        if str(lk.get("label", "")).lower() == "github":
            lk["url"] = gh_url
            updated_link = True
            break
    if not updated_link:
        links.insert(0, {"label": "GitHub", "url": gh_url})

    try:
        repos, repo_cards = fetch_github_profile_repos(gh_login, token=access_token)
        owner.state["repos"] = repos
        owner.state["github_repos"] = repo_cards
        analyze_github(owner.state, repos)
    except Exception:
        pass

    save(owner)
    return RedirectResponse(
        url=f"{frontend}/?{urlencode({'github': 'connected', 'user': gh_login})}",
        status_code=302,
    )


@app.post("/api/auth/github/disconnect", status_code=204)
def github_oauth_disconnect(owner: Owner, db: DB):
    agent.ensure_agent_state(owner.state)
    owner.state.pop("github_connected", None)
    owner.state["repos"] = {}
    owner.state["github_repos"] = []
    owner.state["consent_flags"]["read_github"] = False
    owner.state["user"]["consent"] = bool(owner.state["consent_flags"].get("read_cv"))
    for sk in owner.state.get("skills", {}).values():
        if sk.get("source") == "github":
            sk.update(status="unknown", source=None, level=None, evidence=[])
    for team in teams.memberships(db, owner):
        ctx = teams.WorkspaceTeam(db, owner, team.id)
        ctx.forget_analysis(ctx.actor)
    save(owner)


@app.get("/api/me/profile")
def me_profile(owner: Owner, db: DB):
    backfill_submitted_team_history(db, owner)
    return {**agent.build_profile_view(owner.state), "team_invite_id": owner.state.get("team_invite_id")}


@app.put("/api/me/profile")
def update_me_profile(body: inputs.ProfileUpdateInput, owner: Owner, db: DB):
    agent.ensure_agent_state(owner.state)
    meta = owner.state["profile_meta"]
    clean_name = body.name.strip()
    meta["name"] = clean_name
    meta["bio"] = body.bio.strip()
    meta["tribe"] = body.tribe.strip() or "Thành viên Hustly"
    meta["school"] = body.school.strip()
    meta["province"] = body.province.strip()
    meta["dob"] = body.dob.strip()
    meta["gender"] = body.gender.strip()
    meta["domains"] = [d.strip() for d in body.domains if d.strip()][:10]
    meta["skillset"] = [s.strip() for s in body.skillset if s.strip()][:5]
    meta["needs_onboarding"] = False
    owner.state["user"]["name"] = clean_name
    owner.state["user"]["interests"] = meta["domains"] or owner.state["user"].get("interests", [])
    # Sync self-reported skillset into skills evidence
    for s in meta["skillset"]:
        extract(owner.state, s, "self")
    save(owner)
    # Persist into PostgreSQL Account & DemoProfile for real registered accounts
    uid_val = owner.state["user"]["id"]
    dp = db.get(DemoProfile, uid_val)
    if dp:
        dp.name = clean_name
        if meta["domains"]:
            dp.interests = meta["domains"]
    acc = db.get(Account, uid_val)
    if acc:
        sync_account_state(db, owner)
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
    analyze_github(owner.state, repos)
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
    completed = teams.completed_summaries(db, owner)
    run = agent.run_agent(body.message, owner.state, catalog(db), team=team, completed_teams=completed)
    save(owner)
    return run


@app.post("/api/agent/reset", status_code=204)
def reset_agent_chat(owner: Owner):
    agent.ensure_agent_state(owner.state)
    owner.state["chat_history"] = []
    owner.state.pop("_turn_context", None)
    save(owner)


def auth_cookie(request: Request) -> str:
    token = request.cookies.get(COOKIE, "")
    if not token:
        raise HTTPException(401, "Cần đăng nhập.")
    with Session(engine, expire_on_commit=False) as check_db:
        check_owner = check_db.get(Workspace, digest(token))
        if not check_owner or check_owner.expires <= time():
            raise HTTPException(401, "Phiên không hợp lệ.")
    return token


@app.post("/api/agent/runs/stream")
async def start_agent_run_stream(
    body: inputs.AgentRunRequest,
    request: Request,
    token: Annotated[str, Depends(auth_cookie)],
):
    """Real-time SSE stream that pushes live AI thinking & tool steps and cancels cleanly on disconnect."""
    loop = asyncio.get_running_loop()
    queue: asyncio.Queue[tuple[str, Any]] = asyncio.Queue()
    cancel_event = threading.Event()

    def push(payload: dict[str, Any]) -> None:
        if not cancel_event.is_set():
            loop.call_soon_threadsafe(queue.put_nowait, ("step", payload))

    def push_delta(chunk: str) -> None:
        if not cancel_event.is_set():
            loop.call_soon_threadsafe(queue.put_nowait, ("delta", {"text": chunk}))

    def worker() -> None:
        try:
            with Session(engine, expire_on_commit=False) as db, db.begin():
                owner = db.get(Workspace, digest(token), with_for_update=True)
                if not owner or owner.expires <= time():
                    raise HTTPException(401, "Phiên không hợp lệ.")
                team = teams.for_agent(db, owner, body.message)
                completed = teams.completed_summaries(db, owner)
                run = agent.run_agent(
                    body.message,
                    owner.state,
                    catalog(db),
                    team=team,
                    completed_teams=completed,
                    on_progress=push,
                    on_delta=push_delta,
                    cancel_event=cancel_event,
                )
                if not cancel_event.is_set():
                    save(owner)
            if not cancel_event.is_set():
                loop.call_soon_threadsafe(queue.put_nowait, ("result", run))
        except HTTPException as exc:
            if not cancel_event.is_set():
                loop.call_soon_threadsafe(
                    queue.put_nowait, ("error", {"message": str(exc.detail)})
                )
        except Exception:
            if not cancel_event.is_set():
                loop.call_soon_threadsafe(
                    queue.put_nowait,
                    ("error", {"message": "Không thể hoàn tất yêu cầu lúc này. Vui lòng thử lại."}),
                )

    asyncio.create_task(asyncio.to_thread(worker))

    async def event_gen():
        last_step_ts = 0.0
        try:
            while True:
                if await request.is_disconnected():
                    cancel_event.set()
                    break
                try:
                    event_name, payload = await asyncio.wait_for(queue.get(), timeout=0.4)
                except asyncio.TimeoutError:
                    continue
                if event_name == "step":
                    if payload.get("stage") == "tool_done":
                        continue
                    gap = time() - last_step_ts
                    if last_step_ts > 0 and gap < 0.42:
                        await asyncio.sleep(0.42 - gap)
                    last_step_ts = time()
                yield f"event: {event_name}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"
                if event_name in ("result", "error"):
                    break
        finally:
            cancel_event.set()

    return StreamingResponse(
        event_gen(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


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
def list_notifications(db: DB, owner: Owner):
    agent.ensure_agent_state(owner.state)
    if not owner.state.get("sent_notification_keys"):
        agent.scan_competition_notifications(owner.state, catalog(db))
        save(owner)
    now = time()
    ready = [n for n in owner.state["notifications"] if n.get("ready_at", 0) <= now]
    matches = [m for m in owner.state["team_matches"] if m.get("ready_at", 0) <= now]
    prefs = owner.state["notification_prefs"]
    comp_notifs = [n for n in ready if n.get("type") in ("competition_match", "deadline_reminder")][:4]
    freq_labels = {"weekly_1": "Gộp 1 lần / tuần", "weekly_2": "Gộp 2 lần / tuần", "off": "Đang tắt"}
    return {
        "notifications": ready,
        "team_matches": matches,
        "prefs": prefs,
        "email_preview": {
            "subject": f"[HustlySpace] {len(comp_notifs)} cuộc thi & lịch nhắc đáng chú ý cho {owner.state['profile_meta']['name']}",
            "frequency_label": freq_labels.get(prefs.get("frequency", "weekly_2"), "Gộp 2 lần / tuần"),
            "items": [{"title": n["title"], "body": n["body"]} for n in comp_notifs],
        },
    }


@app.put("/api/me/notifications/prefs")
def update_notification_prefs(body: inputs.NotificationPrefs, owner: Owner):
    agent.ensure_agent_state(owner.state)
    owner.state["notification_prefs"] = {
        "frequency": body.frequency,
        "enabled": body.enabled and body.frequency != "off",
    }
    save(owner)
    return owner.state["notification_prefs"]


@app.post("/api/me/notifications/scan")
def scan_notifications(db: DB, owner: Owner):
    res = agent.scan_competition_notifications(owner.state, catalog(db))
    save(owner)
    return res


@app.get("/api/me/notifications/stream")
async def stream_notifications(request: Request, db: DB, owner: Owner):
    """Realtime SSE push stream for team-match & teammate notifications."""
    token_digest = owner.digest
    user_id = owner.state["user"]["id"]

    async def event_gen():
        sub = broker.subscribe_user(user_id)
        _, q = sub
        try:
            yield "event: connected\ndata: {\"ok\": true}\n\n"
            tick = 0
            while True:
                if await request.is_disconnected():
                    break
                tick += 1
                # 1) Check instant pub/sub events
                while not q.empty():
                    ev_name, ev_data = q.get_nowait()
                    yield f"event: {ev_name}\ndata: {json.dumps(ev_data, ensure_ascii=False)}\n\n"
                # 2) Also flush any DB-queued notifications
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
                try:
                    ev_name, ev_data = await asyncio.wait_for(q.get(), timeout=1.0)
                    yield f"event: {ev_name}\ndata: {json.dumps(ev_data, ensure_ascii=False)}\n\n"
                except asyncio.TimeoutError:
                    if tick % 15 == 0:
                        yield ": keepalive\n\n"
        finally:
            broker.unsubscribe_user(user_id, sub)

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
        res = team_tools.decide(ctx, approval_id, body.decision, body.edited)
        sync_account_state(db, owner)
        _push_team_event(ctx, "approval_decided", notify_others=f"Một đề xuất trong nhóm {ctx.team.name} vừa được xử lý ({'Đã duyệt' if body.decision == 'approve' else 'Đã từ chối'}).")
        return res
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
    uid_val = str((owner.state or {}).get("user", {}).get("id", ""))
    if uid_val.startswith("acc-"):
        acc = db.get(Account, uid_val)
        if acc:
            acc.saved_state = None
            flag_modified(acc, "saved_state")
    teams.erase_memberships(db, owner)
    db.delete(owner)
    response.delete_cookie(COOKIE, path="/api", secure=PRODUCTION, httponly=True, samesite="lax")


@app.get("/api/teams/queue/status")
def team_queue_status(owner: Owner):
    teams.enabled()
    return matchmaking.hub.status(owner.state["user"]["id"])


@app.post("/api/teams/queue/join")
def team_queue_join(body: inputs.CreateTeam, db: DB, owner: Owner):
    teams.enabled()
    contest = require_competition(db, body.contest_id)
    # Prevent joining queue if user already belongs to a team for this contest
    if any(t.contest_id == contest.id for t in teams.memberships(db, owner)):
        raise HTTPException(409, "Bạn đã có nhóm cho cuộc thi này rồi.")
    agent.ensure_agent_state(owner.state)
    return matchmaking.hub.join(
        user_id=owner.state["user"]["id"],
        name=owner.state["profile_meta"].get("name") or owner.state["user"]["name"],
        session_digest=owner.digest,
        contest_id=contest.id,
        contest_title=contest.title,
        skills=matchmaking.extract_skill_labels(owner.state),
    )


@app.post("/api/teams/queue/cancel")
def team_queue_cancel(owner: Owner):
    teams.enabled()
    return matchmaking.hub.cancel(owner.state["user"]["id"])


@app.post("/api/teams/queue/{match_id}/respond")
def team_queue_respond(
    match_id: str,
    body: inputs.QueueRespondInput,
    db: DB,
    owner: Owner,
    background_tasks: BackgroundTasks,
):
    teams.enabled()
    res = matchmaking.hub.respond(db, owner, match_id, body.accept)
    if res.get("status") == "confirmed" and res.get("team_id"):
        res["team"] = teams.WorkspaceTeam(db, owner, res["team_id"], lock=False).view()
        notify_users = res.pop("_notify_users", [])
        contest_title = res.pop("_contest_title", "")
        member_payloads = res.pop("_member_payloads", [])
        background_tasks.add_task(
            matchmaking.notify_match_confirmed,
            res["team_id"],
            contest_title,
            notify_users,
            member_payloads,
        )
    return res


@app.get("/api/teams")
def list_my_teams(db: DB, owner: Owner):
    teams.enabled()
    my_teams = teams.memberships(db, owner)
    return {"items": [teams.WorkspaceTeam(db, owner, t.id, lock=False).view() for t in my_teams]}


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


def _push_team_event(ctx: teams.WorkspaceTeam, reason: str, *, notify_others: str | None = None):
    broker.publish_team(ctx.team.id, "team_update", {"team_id": ctx.team.id, "reason": reason, "ts": time()})
    if notify_others:
        for uid_other, member in ctx.members.items():
            if uid_other == ctx.actor or not member.session_digest:
                continue
            target_ws = ctx.db.get(Workspace, member.session_digest)
            if target_ws and target_ws.expires > time():
                agent.ensure_agent_state(target_ws.state)
                notif = {
                    "id": f"notif-{uid()[:8]}",
                    "type": "team_update",
                    "team_id": ctx.team.id,
                    "title": f"Cập nhật nhóm {ctx.team.name}",
                    "body": notify_others,
                    "message": notify_others,
                    "competition_id": ctx.team.contest_id,
                    "created_at": time(),
                    "ready_at": time(),
                    "delivered": True,
                    "read": False,
                }
                target_ws.state["notifications"].insert(0, notif)
                flag_modified(target_ws, "state")
                broker.publish_user(uid_other, "team_match", {"notification": notif, "team_match": None})


@app.post("/api/teams/{team_id}/members")
def invite_member(body: inputs.InviteMember, ctx: TeamContext):
    ctx.invite(PROFILE_ALIAS.get(body.user_id, body.user_id))
    _push_team_event(ctx, "member_invited", notify_others=f"Bạn vừa được mời vào nhóm {ctx.team.name}. Mở tab Teammate để tham gia ngay!")
    return ctx.view()


@app.put("/api/teams/{team_id}/members/me/consent", status_code=204)
def team_consent(body: inputs.TeamConsent, ctx: TeamContext):
    ctx.consent(body.cv_consent)
    _push_team_event(ctx, "consent_changed")


@app.post("/api/teams/{team_id}/members/me/cv", status_code=204)
def team_upload_own_cv(file: UploadFile, ctx: TeamContext):
    ctx.upload_own(file)
    _push_team_event(ctx, "cv_uploaded", notify_others=f"Một thành viên trong {ctx.team.name} vừa tải lên CV cá nhân.")


@app.post("/api/teams/{team_id}/members/{user_id}/cv", status_code=204)
def team_upload_cv(user_id: str, file: UploadFile, ctx: TeamContext):
    ctx.upload(PROFILE_ALIAS.get(user_id, user_id), file)
    _push_team_event(ctx, "cv_uploaded")


@app.get("/api/teams/{team_id}/stream")
async def team_realtime_stream(team_id: str, request: Request, db: DB, owner: Owner):
    """Realtime SSE stream so all members in the same team see chat/sheet/approval updates live."""
    teams.enabled()
    # Verify membership before opening stream
    teams.WorkspaceTeam(db, owner, team_id, lock=False)

    async def event_gen():
        sub = broker.subscribe_team(team_id)
        _, q = sub
        try:
            yield "event: connected\ndata: {\"ok\": true}\n\n"
            for _ in range(240):
                if await request.is_disconnected():
                    break
                try:
                    ev_name, ev_data = await asyncio.wait_for(q.get(), timeout=1.5)
                    yield f"event: {ev_name}\ndata: {json.dumps(ev_data, ensure_ascii=False)}\n\n"
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
        finally:
            broker.unsubscribe_team(team_id, sub)

    return StreamingResponse(
        event_gen(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.post("/api/teams/{team_id}/messages")
def team_message(body: inputs.TeamMessage, ctx: TeamContext):
    if ctx.team.status != "working":
        raise HTTPException(409, "Chỉ báo tiến độ khi nhóm có kế hoạch đang thực hiện.")
    ctx.progress = body.text
    return agent.run_agent("Đối chiếu cập nhật vừa gửi trong ô tiến độ với việc được giao cho tôi.",
                           ctx.owner.state, [], team=ctx)


@app.post("/api/teams/{team_id}/topic")
def team_set_topic(body: inputs.TeamTopic, ctx: TeamContext):
    topic = ctx.set_topic(body.title, body.summary, source="manual")
    draft = ctx.state.pop("topic_draft", None)
    if isinstance(draft, dict) and draft.get("suggested_tech"):
        ctx.state["suggested_tech"] = draft["suggested_tech"]
    ctx.changed()
    _push_team_event(ctx, "topic_updated")
    return ctx.view()


@app.post("/api/teams/{team_id}/plan")
def team_generate_plan(ctx: TeamContext, db: DB):
    """Step 1: Ensure Topic + Tech Stack is synthesized & reviewed first. Step 2: Propose task plan."""
    ctx.require_leader()
    topic = ctx.state.get("topic")
    topic_locked = isinstance(topic, dict) and topic.get("source") in ("manual", "upload")
    if not topic_locked:
        # Step 1: Always present Topic + Suggested Tech Stack for team review BEFORE generating tasks!
        broker.publish_team(
            ctx.team.id,
            "team_status",
            {"team_id": ctx.team.id, "message": "AI đang tổng hợp đề tài & gợi ý công nghệ (Tech Stack) từ cuộc thảo luận..."},
        )
        try:
            briefs = ctx.state.get("member_briefs") or {
                u: team_tools.member_profile_summary(ctx, u, m) for u, m in ctx.members.items()
            }
            draft_topic = team_chat.summarize_discussion(
                ctx.state.get("chat_log", []),
                briefs,
                ctx.contest.title,
                current_draft=ctx.state.get("topic_draft"),
            )
            ctx.state["topic_draft"] = draft_topic
            ctx.changed()
            _push_team_event(ctx, "topic_draft_ready")
            return ctx.view()
        finally:
            broker.publish_team(ctx.team.id, "team_status", {"team_id": ctx.team.id, "message": None})

    # Step 2: Topic is locked -> ensure Tech Stack is populated, then draft & propose tasks
    broker.publish_team(
        ctx.team.id,
        "team_status",
        {"team_id": ctx.team.id, "message": "AI đang đọc hồ sơ từng thành viên & lập bảng phân công công việc..."},
    )
    try:
        if not ctx.state.get("suggested_tech"):
            briefs = ctx.state.get("member_briefs") or {
                u: team_tools.member_profile_summary(ctx, u, m) for u, m in ctx.members.items()
            }
            draft_topic = team_chat.summarize_discussion(
                ctx.state.get("chat_log", []),
                briefs,
                ctx.contest.title,
                current_draft={"title": topic.get("title", ""), "summary": topic.get("summary", "")},
            )
            if draft_topic.get("suggested_tech"):
                ctx.state["suggested_tech"] = draft_topic["suggested_tech"]
                ctx.changed()
        run_id = f"tr-{ctx.team.id}-{uid()}"
        plan = team_tools.draft(ctx)
        team_tools.save_plan(ctx, run_id, plan["plan_id"])
        ctx.state.pop("topic_draft", None)
        tech_list = ", ".join(ctx.state.get("suggested_tech") or [])
        ctx.append_chat({
            "id": uid(),
            "sender_id": "ai",
            "sender_name": "Hustly AI Agent",
            "role": "assistant",
            "text": (
                f"**Đề tài đã chốt:** {topic.get('title', '')}\n"
                + (f"**Tech Stack gợi ý:** {tech_list}\n" if tech_list else "")
                + f"Mình đã phân tích hồ sơ của {len(ctx.members)} thành viên và lập **{len(plan['tasks'])} đầu việc** bên dưới. "
                + "Trưởng nhóm xem lại, chỉnh sửa nếu cần rồi bấm **Duyệt & thực thi** nhé!"
            ),
            "category": "plan",
            "stage": "plan",
        })
        ctx.changed()
        _push_team_event(ctx, "plan_proposed")
        return ctx.view()
    finally:
        broker.publish_team(ctx.team.id, "team_status", {"team_id": ctx.team.id, "message": None})


@app.post("/api/teams/{team_id}/summarize")
def team_summarize_discussion(body: inputs.TeamSummarizeInput, ctx: TeamContext):
    """Synthesize or revise the team's discussion into a reviewable topic + tech stack draft."""
    broker.publish_team(
        ctx.team.id,
        "team_status",
        {"team_id": ctx.team.id, "message": "AI đang tổng hợp đề tài & gợi ý công nghệ (Tech Stack) từ cuộc thảo luận..."},
    )
    try:
        briefs = ctx.state.get("member_briefs") or {
            u: team_tools.member_profile_summary(ctx, u, m) for u, m in ctx.members.items()
        }
        draft = team_chat.summarize_discussion(
            ctx.state.get("chat_log", []),
            briefs,
            ctx.contest.title,
            current_draft=ctx.state.get("topic_draft"),
            feedback=body.feedback.strip() or None,
        )
        ctx.state["topic_draft"] = draft
        ctx.changed()
        _push_team_event(ctx, "topic_draft_ready")
        return ctx.view()
    finally:
        broker.publish_team(ctx.team.id, "team_status", {"team_id": ctx.team.id, "message": None})


@app.post("/api/teams/{team_id}/topic/file")
def team_upload_topic_file(file: UploadFile, ctx: TeamContext):
    raw_text = read_cv(file).strip()
    lines = [ln.strip() for ln in raw_text.splitlines() if ln.strip()]
    title = (lines[0] if lines else (file.filename or "Đề tài tải lên"))[:200]
    summary = "\n".join(lines[1:])[:1500] if len(lines) > 1 else raw_text[:1500]
    topic = ctx.set_topic(title, summary, source="upload", filename=file.filename or "de-tai.txt")
    ctx.append_chat({
        "id": uid(),
        "sender_id": "ai",
        "sender_name": "Hustly AI Agent",
        "role": "assistant",
        "text": f"Đã đọc tệp đề tài **{topic['filename']}** và ghi nhận đề tài: **{topic['title']}**.\n"
                f"Nhóm đã sẵn sàng để mình phân tích CV thành viên và lập kế hoạch phân công!",
        "category": "topic",
        "stage": "upload",
    })
    return ctx.view()


@app.post("/api/teams/{team_id}/chat")
def team_group_chat(body: inputs.TeamMessage, ctx: TeamContext, db: DB):
    """Three-layer Group Chat pipeline: Regex -> LLM-as-a-Judge -> Tool Calling (HITL)."""
    regex_res = team_chat.regex_classify(body.text)
    verdict = team_chat.judge_message(
        body.text,
        regex_res,
        existing_topic=ctx.state.get("topic"),
        tasks=ctx.backlog(),
    )
    sender_profile = db.get(DemoProfile, ctx.actor)
    sender_name = sender_profile.name if sender_profile else ctx.actor
    ctx.append_chat({
        "id": uid(),
        "sender_id": ctx.actor,
        "sender_name": sender_name,
        "role": "user",
        "text": body.text,
        "category": verdict["category"],
        "stage": verdict["stage"],
        "reason": verdict["reason"],
    })

    run = None
    cat = verdict["category"]

    if cat == "noise":
        return {"team": ctx.view(), "filter": verdict, "run": None}

    if cat == "topic":
        extracted = verdict.get("extracted_topic") or body.text[:180]
        ctx.set_topic(extracted, body.text, source="chat_extracted")
        ctx.append_chat({
            "id": uid(),
            "sender_id": "ai",
            "sender_name": "Hustly AI Agent",
            "role": "assistant",
            "text": f"Mình vừa lọc được nội dung đề tài từ cuộc thảo luận của nhóm: **{extracted}**.\n"
                    f"Khi thành viên đã bật quyền đọc CV, trưởng nhóm bấm **Phân tích & Chia việc** để mình lập backlog theo đề tài này nhé!",
            "category": "topic",
            "stage": verdict["stage"],
        })
        return {"team": ctx.view(), "filter": verdict, "run": None}

    if cat == "progress":
        if ctx.team.status in ("submitted", "finalized"):
            ctx.append_chat({
                "id": uid(),
                "sender_id": "ai",
                "sender_name": "Hustly AI Agent",
                "role": "assistant",
                "text": "Nhóm đã nộp bài dự thi rồi nên bảng công việc đã được khóa — không thể tích hoàn thành thêm đầu việc nữa. Bạn hãy chuyển sang tab **Nộp & Điểm** để tính điểm đóng góp hoặc xuất phiếu minh chứng nhé!",
                "category": "progress",
                "stage": verdict["stage"],
            })
            return {"team": ctx.view(), "filter": verdict, "run": None}
        if ctx.team.status != "working":
            ctx.append_chat({
                "id": uid(),
                "sender_id": "ai",
                "sender_name": "Hustly AI Agent",
                "role": "assistant",
                "text": "Nhóm hiện chưa có kế hoạch phân công được duyệt nên chưa thể tích hoàn thành việc. Trưởng nhóm hãy duyệt bảng công việc trước nhé!",
                "category": "progress",
                "stage": verdict["stage"],
            })
            return {"team": ctx.view(), "filter": verdict, "run": None}
        ctx.progress = body.text
        run = agent.run_agent(
            "Đối chiếu cập nhật vừa gửi trong ô tiến độ với việc được giao cho tôi.",
            ctx.owner.state,
            [],
            team=ctx,
        )
        summary_text = next(
            (c["text"] for c in run.get("cards", []) if c.get("type") == "text"),
            "Mình đã đối chiếu tiến độ công việc của bạn và tạo thẻ chờ xác nhận (Human-in-the-loop).",
        )
        ctx.append_chat({
            "id": uid(),
            "sender_id": "ai",
            "sender_name": "Hustly AI Agent",
            "role": "assistant",
            "text": summary_text,
            "category": "progress",
            "stage": verdict["stage"],
            "run_id": run.get("id"),
        })
        return {"team": ctx.view(), "filter": verdict, "run": run}

    # cat == "plan" -> route to real LLM tool calling for the team
    run = agent.run_agent(body.text, ctx.owner.state, catalog(db), team=ctx)
    summary_text = next(
        (c["text"] for c in run.get("cards", []) if c.get("type") == "text"),
        "Mình đã xử lý yêu cầu nhóm của bạn. Hãy xem kết quả phân tích hoặc thẻ chờ duyệt ngay bên dưới.",
    )
    ctx.append_chat({
        "id": uid(),
        "sender_id": "ai",
        "sender_name": "Hustly AI Agent",
        "role": "assistant",
        "text": summary_text,
        "category": "plan",
        "stage": verdict["stage"],
        "run_id": run.get("id"),
    })
    return {"team": ctx.view(), "filter": verdict, "run": run}


@app.post("/api/teams/{team_id}/chat/stream")
async def team_group_chat_stream(
    team_id: str,
    body: inputs.TeamMessage,
    request: Request,
    token: Annotated[str, Depends(auth_cookie)],
):
    """Real-time SSE stream for Teammate group chat: Regex -> LLM-as-a-Judge -> Tool Calling."""
    loop = asyncio.get_running_loop()
    queue: asyncio.Queue[tuple[str, Any]] = asyncio.Queue()
    cancel_event = threading.Event()

    def push(payload: dict[str, Any]) -> None:
        if not cancel_event.is_set():
            loop.call_soon_threadsafe(queue.put_nowait, ("step", payload))

    def worker() -> None:
        try:
            # Phase 1 (~5ms): Save & COMMIT the member's message immediately and push over WebSocket
            # so all teammates see the message in real time BEFORE background AI runs!
            msg_id = uid()
            with Session(engine, expire_on_commit=False) as db, db.begin():
                teams.enabled()
                owner = db.get(Workspace, digest(token), with_for_update=True)
                if not owner or owner.expires <= time():
                    raise HTTPException(401, "Phiên không hợp lệ.")
                ctx = teams.WorkspaceTeam(db, owner, team_id)
                sender_profile = db.get(DemoProfile, ctx.actor)
                sender_name = sender_profile.name if sender_profile else ctx.actor
                existing_topic = ctx.state.get("topic")
                current_backlog = ctx.backlog()
                ctx.append_chat({
                    "id": msg_id,
                    "sender_id": ctx.actor,
                    "sender_name": sender_name,
                    "role": "user",
                    "text": body.text,
                    "category": "noise",
                    "stage": "instant",
                    "reason": "",
                })
            # Broadcast AFTER PostgreSQL COMMIT so teammates read the committed message immediately!
            broker.publish_team(team_id, "team_update", {"team_id": team_id, "reason": "user_message"})

            # Phase 2: Background AI analysis (Regex -> Judge -> Topic/Progress/Plan)
            push({"stage": "regex", "message": "AI chạy ngầm đang lọc tin nhắn..."})
            regex_res = team_chat.regex_classify(body.text)

            if regex_res["category"] != "noise" or regex_res["confidence"] != "high":
                push({"stage": "judge", "message": "AI chạy ngầm đang tách tin tán gẫu & ý chính..."})
            verdict = team_chat.judge_message(
                body.text,
                regex_res,
                existing_topic=existing_topic,
                tasks=current_backlog,
            )

            with Session(engine, expire_on_commit=False) as db, db.begin():
                owner = db.get(Workspace, digest(token), with_for_update=True)
                if not owner or owner.expires <= time():
                    raise HTTPException(401, "Phiên không hợp lệ.")
                ctx = teams.WorkspaceTeam(db, owner, team_id)
                # Update the saved message's classification metadata
                for entry in ctx.state.get("chat_log", []):
                    if entry.get("id") == msg_id:
                        entry["category"] = verdict["category"]
                        entry["stage"] = verdict["stage"]
                        entry["reason"] = verdict["reason"]
                        ctx.changed()
                        break

                run = None
                cat = verdict["category"]

                if cat == "topic" and ctx.team.status == "forming":
                    push({"stage": "topic", "message": "AI chạy ngầm đang ghi nhận ý tưởng thảo luận..."})
                    extracted = verdict.get("extracted_topic") or body.text[:180]
                    ctx.set_topic(extracted, body.text, source="chat_extracted")
                elif cat == "progress":
                    if ctx.team.status in ("submitted", "finalized"):
                        ctx.append_chat({
                            "id": uid(),
                            "sender_id": "ai",
                            "sender_name": "Hustly AI Agent",
                            "role": "assistant",
                            "text": "Nhóm đã nộp bài dự thi rồi nên bảng công việc đã được khóa — không thể tích hoàn thành thêm đầu việc nữa. Bạn hãy chuyển sang tab **Nộp & Điểm** để tính điểm đóng góp hoặc xuất phiếu minh chứng nhé!",
                            "category": "progress",
                            "stage": verdict["stage"],
                        })
                    elif ctx.team.status != "working":
                        ctx.append_chat({
                            "id": uid(),
                            "sender_id": "ai",
                            "sender_name": "Hustly AI Agent",
                            "role": "assistant",
                            "text": "Nhóm hiện chưa có kế hoạch phân công được duyệt nên chưa thể tích hoàn thành việc. Trưởng nhóm hãy duyệt bảng công việc trước nhé!",
                            "category": "progress",
                            "stage": verdict["stage"],
                        })
                    else:
                        ctx.progress = body.text
                        explicit_ids = team_tools.extract_task_ids(body.text)
                        if explicit_ids:
                            push({"stage": "progress", "message": f"AI đang đối chiếu mã đầu việc {explicit_ids[0]} và tích trên bảng công việc..."})
                            run_id = f"tr-{ctx.team.id}-{uid()}"
                            cards: list[dict[str, Any]] = []
                            _, step_summary, status = team_tools.report(ctx, run_id, cards)
                            run = {
                                "id": run_id,
                                "status": status,
                                "steps": [{"tool": "report_task_done", "status": "ok", "summary": step_summary}],
                                "cards": cards,
                            }
                            ctx.remember(run)
                        else:
                            run = agent.run_agent(
                                "Đối chiếu cập nhật vừa gửi trong ô tiến độ với việc được giao cho tôi.",
                                ctx.owner.state,
                                [],
                                team=ctx,
                                on_progress=push,
                                cancel_event=cancel_event,
                            )
                        summary_text = next(
                            (c["text"] for c in run.get("cards", []) if c.get("type") == "text"),
                            "Mình đã tích tạm đầu việc trên bảng công việc và gửi cho đồng đội xác nhận.",
                        )
                        ctx.append_chat({
                            "id": uid(),
                            "sender_id": "ai",
                            "sender_name": "Hustly AI Agent",
                            "role": "assistant",
                            "text": summary_text,
                            "category": "progress",
                            "stage": verdict["stage"],
                            "run_id": run.get("id"),
                        })
                elif cat == "plan":
                    run = agent.run_agent(
                        body.text,
                        ctx.owner.state,
                        catalog(db),
                        team=ctx,
                        on_progress=push,
                        cancel_event=cancel_event,
                    )
                    summary_text = next(
                        (c["text"] for c in run.get("cards", []) if c.get("type") == "text"),
                        "Mình đã xử lý yêu cầu nhóm của bạn. Hãy xem kết quả phân tích hoặc thẻ chờ duyệt ngay bên dưới.",
                    )
                    ctx.append_chat({
                        "id": uid(),
                        "sender_id": "ai",
                        "sender_name": "Hustly AI Agent",
                        "role": "assistant",
                        "text": summary_text,
                        "category": "plan",
                        "stage": verdict["stage"],
                        "run_id": run.get("id"),
                    })

                result_payload = {"team": ctx.view(), "filter": verdict, "run": run}
            # Broadcast AFTER Phase 2 COMMIT so all teammates get updated topic/tech/plan immediately!
            broker.publish_team(team_id, "team_update", {"team_id": team_id, "reason": "ai_analyzed"})
            loop.call_soon_threadsafe(queue.put_nowait, ("result", result_payload))
        except HTTPException as exc:
            loop.call_soon_threadsafe(queue.put_nowait, ("error", {"message": str(exc.detail)}))
        except Exception:
            loop.call_soon_threadsafe(
                queue.put_nowait,
                ("error", {"message": "Không thể xử lý tin nhắn nhóm lúc này. Vui lòng thử lại."}),
            )

    asyncio.create_task(asyncio.to_thread(worker))

    async def event_gen():
        last_step_ts = 0.0
        try:
            while True:
                if await request.is_disconnected():
                    cancel_event.set()
                    break
                try:
                    event_name, payload = await asyncio.wait_for(queue.get(), timeout=0.4)
                except asyncio.TimeoutError:
                    continue
                if event_name == "step":
                    if payload.get("stage") == "tool_done":
                        continue
                    gap = time() - last_step_ts
                    if last_step_ts > 0 and gap < 0.42:
                        await asyncio.sleep(0.42 - gap)
                    last_step_ts = time()
                yield f"event: {event_name}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"
                if event_name in ("result", "error"):
                    break
        finally:
            cancel_event.set()

    return StreamingResponse(
        event_gen(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.post("/api/teams/{team_id}/submit")
def team_submit(body: inputs.TeamSubmission, ctx: TeamContext):
    view = contributions.submit(ctx, str(body.submission_link))
    _push_team_event(ctx, "team_submitted", notify_others=f"Nhóm {ctx.team.name} vừa nộp bài! Hãy kiểm tra và xác nhận điểm đóng góp của bạn.")
    return view


@app.websocket("/api/ws")
async def realtime_websocket(websocket: WebSocket):
    """Bidirectional WebSocket (TCP) for instant matchmaking, team chat sync & notifications."""
    token = websocket.cookies.get(COOKIE, "")
    if not token:
        await websocket.close(code=4401)
        return
    token_digest = digest(token)
    with Session(engine) as db:
        owner = db.get(Workspace, token_digest)
        if not owner or owner.expires <= time():
            await websocket.close(code=4401)
            return
        user_id = owner.state["user"]["id"]
        initial_teams = [t.id for t in teams.memberships(db, owner)] if settings.team_feature_enabled else []

    await websocket.accept()
    user_sub = broker.subscribe_user(user_id)
    team_subs: dict[str, tuple[asyncio.AbstractEventLoop, asyncio.Queue]] = {}
    for tid in initial_teams:
        team_subs[tid] = broker.subscribe_team(tid)

    app_logger.info("WebSocket connected user=%s teams=%d", user_id, len(team_subs))
    await websocket.send_json({"event": "connected", "data": {"ok": True, "user_id": user_id}})

    async def reader():
        try:
            while True:
                msg = await websocket.receive_json()
                action = msg.get("action")
                if action == "ping":
                    await websocket.send_json({"event": "pong", "data": {"ts": time()}})
                elif action == "subscribe_team":
                    tid = str(msg.get("team_id") or "").strip()
                    if tid and tid not in team_subs:
                        with Session(engine) as db:
                            owner = db.get(Workspace, token_digest)
                            if owner and owner.expires > time():
                                try:
                                    teams.WorkspaceTeam(db, owner, tid, lock=False)
                                    team_subs[tid] = broker.subscribe_team(tid)
                                except HTTPException:
                                    pass
        except (WebSocketDisconnect, Exception):
            pass

    async def writer():
        _, user_q = user_sub
        while True:
            # Drain user events immediately
            while not user_q.empty():
                ev_name, ev_data = user_q.get_nowait()
                await websocket.send_json({"event": ev_name, "data": ev_data})
            # Drain subscribed team events immediately
            for _, tq in list(team_subs.values()):
                while not tq.empty():
                    ev_name, ev_data = tq.get_nowait()
                    await websocket.send_json({"event": ev_name, "data": ev_data})
            try:
                ev_name, ev_data = await asyncio.wait_for(user_q.get(), timeout=0.25)
                await websocket.send_json({"event": ev_name, "data": ev_data})
            except asyncio.TimeoutError:
                pass

    read_task = asyncio.create_task(reader())
    write_task = asyncio.create_task(writer())
    try:
        done, pending = await asyncio.wait(
            {read_task, write_task},
            return_when=asyncio.FIRST_COMPLETED,
        )
        for task in pending:
            task.cancel()
        for task in done:
            try:
                task.result()
            except Exception:
                pass
    finally:
        broker.unsubscribe_user(user_id, user_sub)
        for tid, sub in team_subs.items():
            broker.unsubscribe_team(tid, sub)
        app_logger.info("WebSocket disconnected user=%s", user_id)


@app.post("/api/teams/{team_id}/elect-leader")
def team_elect_leader(body: inputs.ElectLeaderInput, ctx: TeamContext):
    winner = ctx.vote_leader(body.candidate_id)
    if winner:
        winner_dp = ctx.db.get(DemoProfile, winner)
        wname = winner_dp.name if winner_dp else winner
        _push_team_event(ctx, "leader_elected", notify_others=f"Nhóm {ctx.team.name} đã thống nhất bầu {wname} làm Trưởng nhóm (Lead).")
    else:
        _push_team_event(ctx, "leader_vote")
    return ctx.view()


@app.post("/api/teams/{team_id}/leave")
def team_leave(ctx: TeamContext):
    team_name = ctx.team.name
    still_exists = ctx.leave()
    if still_exists:
        _push_team_event(ctx, "member_left", notify_others=f"Một thành viên vừa rời khỏi {team_name}.")
    return {"ok": True}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=settings.app_port, access_log=False,
                server_header=False, proxy_headers=False)
