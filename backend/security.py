import hashlib
import hmac
import secrets
from collections import OrderedDict, deque
from time import monotonic

from fastapi.responses import JSONResponse

from backend.db import settings

PRODUCTION = settings.app_env == "production"
if PRODUCTION and len(settings.session_secret) < 32:
    raise RuntimeError("Cần SESSION_SECRET dài ít nhất 32 ký tự.")
SECRET = (settings.session_secret or secrets.token_hex(32)).encode()
COOKIE = "hustly_session"
TTL = 86400
windows = OrderedDict()


def digest(token):
    return hmac.new(SECRET, token.encode(), hashlib.sha256).hexdigest()


def error(status, message):
    return JSONResponse({"error": {"code": str(status), "message": message}}, status_code=status)


def limited(key):
    now = monotonic()
    window = windows.setdefault(key, deque())
    windows.move_to_end(key)
    if len(windows) > 10000:
        windows.popitem(last=False)
    while window and window[0] <= now - 60:
        window.popleft()
    if len(window) >= settings.rate_limit_per_minute:
        return True
    window.append(now)
    return False


async def guard(request, call_next):
    if request.url.path.startswith("/api/") and request.method != "OPTIONS":
        origin = request.headers.get("origin")
        if origin and origin not in (settings.frontend_origin, str(request.base_url).rstrip("/")):
            return error(403, "Nguồn truy cập không hợp lệ.")
        if request.headers.get("sec-fetch-site") == "cross-site" and not origin:
            return error(403, "Yêu cầu khác trang.")
        size = request.headers.get("content-length", "0")
        if not size.isdigit() or len(size) > 9 or int(size) > 2_100_000:
            return error(413, "Yêu cầu quá lớn.")
        if request.headers.get("transfer-encoding"):
            return error(411, "Cần Content-Length.")
        host = request.client.host if request.client else "unknown"
        if limited(host):
            return error(429, "Quá nhiều yêu cầu. Thử lại sau một phút.")
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response
