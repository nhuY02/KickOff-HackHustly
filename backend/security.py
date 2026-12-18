import hashlib
import hmac
import logging
import secrets
from collections import OrderedDict, deque
from math import ceil
from time import monotonic

from fastapi.responses import JSONResponse

from backend.db import settings
from backend.logging_config import request_id_var, safe_trace

PRODUCTION = settings.app_env == "production"
if PRODUCTION and len(settings.session_secret) < 32:
    raise RuntimeError("Cần SESSION_SECRET dài ít nhất 32 ký tự.")
SECRET = (settings.session_secret or secrets.token_hex(32)).encode()
COOKIE = "hustly_session"
TTL = 86400
windows = OrderedDict()
logger = logging.getLogger(__name__)
http_logger = logging.getLogger("hustly.http")


def digest(token):
    return hmac.new(SECRET, token.encode(), hashlib.sha256).hexdigest()


def error(status, message):
    return JSONResponse({"error": {"code": str(status), "message": message}}, status_code=status)


def retry_after(key, limit, period=60):
    now = monotonic()
    window = windows.setdefault(key, deque())
    windows.move_to_end(key)
    if len(windows) > 10000:
        windows.popitem(last=False)
    while window and window[0] <= now - period:
        window.popleft()
    if len(window) >= limit:
        return ceil(window[0] + period - now)
    window.append(now)
    return 0


async def guard(request, call_next):
    if request.url.path.startswith("/api/") and request.method != "OPTIONS":
        origin = request.headers.get("origin")
        if origin and origin not in (settings.frontend_origin, str(request.base_url).rstrip("/")):
            return error(403, "Nguồn truy cập không hợp lệ.")
        if (
            request.headers.get("sec-fetch-site") == "cross-site"
            and not origin
            and not (request.method == "GET" and request.url.path.startswith("/api/auth/github/"))
        ):
            return error(403, "Yêu cầu khác trang.")
        host = request.client.host if request.client else "unknown"
        wait = retry_after(("api", host), settings.rate_limit_per_minute)
        if request.method == "POST" and request.url.path.rstrip("/") == "/api/auth/demo":
            # There is no password/account pair: all visitors share three public demo IDs.
            wait = max(wait, retry_after(("login", host), 5))
        if wait:
            response = error(429, f"Quá nhiều yêu cầu. Thử lại sau {wait} giây.")
            response.headers["Retry-After"] = str(wait)
            return response
        if request.url.path.startswith(("/api/me/", "/api/teams/")) and not request.cookies.get(COOKIE):
            return error(401, "Cần đăng nhập.")
        size = request.headers.get("content-length", "0")
        path = request.url.path
        upload = (
            path == "/api/me/cv"
            or (path.startswith("/api/teams/") and (path.endswith("/cv") or path.endswith("/topic/file")))
        )
        limit = 2_100_000 if upload else 160_000
        if not size.isascii() or not size.isdigit() or len(size) > 9 or int(size) > limit:
            return error(413, "Yêu cầu quá lớn.")
        if request.headers.get("transfer-encoding"):
            return error(411, "Cần Content-Length.")
    return await call_next(request)


async def secure_responses(request, call_next):
    req_id = secrets.token_hex(4)
    token = request_id_var.set(req_id)
    started = monotonic()
    try:
        try:
            response = await call_next(request)
        except Exception as exc:
            # Exception messages can contain private inputs, URLs or SQL parameters.
            logger.error(
                "Unhandled API error (%s) on %s %s at %s",
                type(exc).__name__,
                request.method,
                request.url.path,
                safe_trace(exc),
            )
            response = error(500, "Máy chủ gặp lỗi. Vui lòng thử lại sau.")
        duration_ms = int((monotonic() - started) * 1000)
        status = response.status_code
        path = request.url.path
        if path != "/health":
            log_fn = (
                http_logger.error
                if status >= 500
                else http_logger.warning
                if status >= 400
                else http_logger.info
            )
            log_fn("%s %s -> %d (%dms)", request.method, path, status, duration_ms)
        response.headers["X-Request-Id"] = req_id
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
        response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        if PRODUCTION or request.url.scheme == "https":
            response.headers["Strict-Transport-Security"] = "max-age=31536000"
        return response
    finally:
        request_id_var.reset(token)
