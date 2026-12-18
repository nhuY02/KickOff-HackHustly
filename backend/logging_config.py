"""Centralized, privacy-safe logging for the Hustly backend.

Writes structured logs to:
- stdout (visible via `docker compose logs -f api`)
- logs/backend.log (INFO+, rotating 5 MB x 5)
- logs/errors.log (WARNING+, rotating 5 MB x 5)

Never logs secrets, cookies, API keys, prompts, or raw exception messages.
"""
from __future__ import annotations

from contextvars import ContextVar
import logging
from logging.handlers import RotatingFileHandler
import os
from pathlib import Path
import re
import sys
import traceback

ROOT = Path(__file__).resolve().parents[1]
request_id_var: ContextVar[str] = ContextVar("request_id", default="-")

_SECRET_PATTERNS = (
    (re.compile(r"(Bearer\s+)[A-Za-z0-9._\-]+", re.I), r"\1[REDACTED]"),
    (re.compile(r"\b(sk|gho|ghp|ghu|ghs)_[A-Za-z0-9_\-]{8,}\b"), r"\1_[REDACTED]"),
    (re.compile(r"\bsk-[A-Za-z0-9_\-]{12,}\b"), "sk-[REDACTED]"),
    (re.compile(r"(hustly_session=)[^;\s]+", re.I), r"\1[REDACTED]"),
)

_CONFIGURED = False


class _ContextAndPrivacyFilter(logging.Filter):
    """Attaches request_id and redacts accidental credential patterns."""

    def filter(self, record: logging.LogRecord) -> bool:
        record.request_id = request_id_var.get("-")
        if isinstance(record.msg, str) and not record.args:
            msg = record.msg
            for pattern, repl in _SECRET_PATTERNS:
                msg = pattern.sub(repl, msg)
            record.msg = msg
        return True


def safe_trace(exc: BaseException, limit: int = 5) -> str:
    """Return compact file:line:func frames without exposing exception message text."""
    tb = exc.__traceback__
    if tb is None:
        return "no-traceback"
    frames = traceback.extract_tb(tb)[-limit:]
    parts = [f"{Path(f.filename).name}:{f.lineno}:{f.name}" for f in frames]
    return " -> ".join(parts) if parts else "no-frames"


def setup_logging() -> Path | None:
    """Configure root/app loggers idempotently. Returns log directory if file logging is active."""
    global _CONFIGURED
    if _CONFIGURED:
        return Path(os.environ.get("LOG_DIR", str(ROOT / "logs")))

    level_name = os.environ.get("LOG_LEVEL", "INFO").upper()
    level = getattr(logging, level_name, logging.INFO)

    fmt = logging.Formatter(
        fmt="%(asctime)s | %(levelname)-7s | %(name)s | req=%(request_id)s | %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
    )
    privacy_filter = _ContextAndPrivacyFilter()

    root = logging.getLogger()
    root.setLevel(level)

    # Avoid duplicating handlers if reload or tests import multiple times
    existing_tags = {getattr(h, "_hustly_tag", None) for h in root.handlers}

    if "stdout" not in existing_tags:
        console = logging.StreamHandler(sys.stdout)
        console.setLevel(level)
        console.setFormatter(fmt)
        console.addFilter(privacy_filter)
        console._hustly_tag = "stdout"  # type: ignore[attr-defined]
        root.addHandler(console)

    log_dir = Path(os.environ.get("LOG_DIR", str(ROOT / "logs")))
    active_dir: Path | None = None
    try:
        log_dir.mkdir(parents=True, exist_ok=True)
        if "file_all" not in existing_tags:
            all_handler = RotatingFileHandler(
                log_dir / "backend.log",
                maxBytes=5 * 1024 * 1024,
                backupCount=5,
                encoding="utf-8",
            )
            all_handler.setLevel(level)
            all_handler.setFormatter(fmt)
            all_handler.addFilter(privacy_filter)
            all_handler._hustly_tag = "file_all"  # type: ignore[attr-defined]
            root.addHandler(all_handler)

        if "file_err" not in existing_tags:
            err_handler = RotatingFileHandler(
                log_dir / "errors.log",
                maxBytes=5 * 1024 * 1024,
                backupCount=5,
                encoding="utf-8",
            )
            err_handler.setLevel(logging.WARNING)
            err_handler.setFormatter(fmt)
            err_handler.addFilter(privacy_filter)
            err_handler._hustly_tag = "file_err"  # type: ignore[attr-defined]
            root.addHandler(err_handler)
        active_dir = log_dir
    except OSError:
        # Read-only filesystem fallback: keep stdout logging working cleanly.
        logging.getLogger("hustly.boot").warning("File logging disabled (log dir not writable)")

    # Quiet noisy third-party loggers while keeping warnings/errors visible
    for noisy in ("httpx", "httpcore", "openai", "urllib3", "uvicorn.access"):
        logging.getLogger(noisy).setLevel(logging.WARNING)

    _CONFIGURED = True
    return active_dir
