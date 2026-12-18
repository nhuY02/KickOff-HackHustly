"""Password policy, scrypt hashing, email OTP verification, and password reset."""
from __future__ import annotations

from email.message import EmailMessage
import hashlib
import hmac
import logging
import re
import secrets
import smtplib
from time import time

from fastapi import HTTPException

from backend.db import Account, DemoProfile, HustlyProfile, settings

logger = logging.getLogger("hustly.auth")

OTP_TTL_SECONDS = 15 * 60  # 15 minutes
_EMAIL_RE = re.compile(r"^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$")
_SPECIAL_RE = re.compile(r"[^A-Za-z0-9\s]")


def normalize_email(raw: str) -> str:
    email = (raw or "").strip().lower()
    if not _EMAIL_RE.match(email) or len(email) > 160:
        raise HTTPException(422, "Địa chỉ email không hợp lệ.")
    return email


def validate_password_strength(password: str) -> None:
    """Enforce >= 8 chars, uppercase, lowercase, digit, and special character."""
    if not isinstance(password, str) or len(password) < 8:
        raise HTTPException(422, "Mật khẩu phải có ít nhất 8 ký tự.")
    if len(password) > 128:
        raise HTTPException(422, "Mật khẩu tối đa 128 ký tự.")
    missing = []
    if not re.search(r"[A-Z]", password):
        missing.append("chữ in hoa")
    if not re.search(r"[a-z]", password):
        missing.append("chữ thường")
    if not re.search(r"\d", password):
        missing.append("chữ số")
    if not _SPECIAL_RE.search(password):
        missing.append("ký tự đặc biệt")
    if missing:
        raise HTTPException(
            422,
            f"Mật khẩu cần có đủ: {', '.join(missing)}.",
        )


def hash_password(password: str) -> str:
    """Hash password with memory-hard scrypt + random 16-byte salt."""
    salt = secrets.token_bytes(16)
    dk = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=2**14, r=8, p=1, dklen=32)
    return f"scrypt$16384$8$1${salt.hex()}${dk.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, n_s, r_s, p_s, salt_hex, dk_hex = stored.split("$")
        if scheme != "scrypt":
            return False
        dk = hashlib.scrypt(
            password.encode("utf-8"),
            salt=bytes.fromhex(salt_hex),
            n=int(n_s),
            r=int(r_s),
            p=int(p_s),
            dklen=32,
        )
        return hmac.compare_digest(dk.hex(), dk_hex)
    except Exception:
        return False


def generate_otp() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


def hash_otp(email: str, code: str) -> str:
    return hashlib.sha256(f"{email.lower()}:{code.strip()}".encode("utf-8")).hexdigest()


def verify_otp(email: str, code: str, stored_hash: str | None, expires_at: float | None) -> bool:
    if not stored_hash or not expires_at or expires_at < time():
        return False
    return hmac.compare_digest(hash_otp(email, code), stored_hash)


def send_email_otp(to_email: str, code: str, *, purpose: str) -> dict[str, object]:
    """Send 6-digit OTP via real SMTP. Never leaks OTP in API responses."""
    subject = (
        "[HustlySpace] Mã xác thực email tài khoản"
        if purpose == "verify"
        else "[HustlySpace] Mã đặt lại mật khẩu"
    )
    body = (
        f"Xin chào,\n\n"
        f"Mã xác nhận 6 chữ số của bạn là: {code}\n"
        f"Mã có hiệu lực trong 15 phút. Không chia sẻ mã này cho người khác.\n\n"
        f"— Hustly AI Agent"
    )
    if not (settings.smtp_host and settings.smtp_user and settings.smtp_password):
        logger.warning("SMTP not configured for %s OTP email", purpose)
        raise HTTPException(
            503,
            "Chưa cấu hình máy chủ gửi email (SMTP_USER / SMTP_PASSWORD trong .env). Vui lòng điền Gmail App Password và khởi động lại backend.",
        )
    try:
        msg = EmailMessage()
        msg["Subject"] = subject
        msg["From"] = settings.smtp_from or settings.smtp_user
        msg["To"] = to_email
        msg.set_content(body)
        smtp_pass = settings.smtp_password.replace(" ", "")
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=12) as server:
            server.starttls()
            server.login(settings.smtp_user, smtp_pass)
            server.send_message(msg)
        logger.info("Sent %s OTP email via SMTP", purpose)
        return {"delivery": "email"}
    except Exception as exc:
        logger.error("SMTP send failed (%s)", type(exc).__name__)
        raise HTTPException(
            503,
            "Không gửi được email xác thực. Hãy kiểm tra lại SMTP_USER và Gmail App Password (16 ký tự) trong .env.",
        ) from None


def ensure_account_profile_rows(db, account: Account) -> DemoProfile:
    """Ensure DemoProfile & HustlyProfile rows exist so TeamMember FKs and agent flows work natively."""
    profile = db.get(DemoProfile, account.id)
    if not profile:
        profile = DemoProfile(
            id=account.id,
            name=account.name,
            year=2,
            interests=["Backend", "AI"],
            goal="experience",
            consent=False,
            is_mock=False,
            skills=[],
        )
        db.add(profile)
    else:
        profile.name = account.name

    hustly = db.get(HustlyProfile, account.id)
    if not hustly:
        hustly = HustlyProfile(
            id=account.id,
            data={
                "id": account.id,
                "name": account.name,
                "bio": f"Tài khoản thành viên HustlySpace ({account.email}).",
                "tribe": "Hustly Builder",
                "social_links": [],
                "dob": "",
                "gender": "",
                "province": "",
                "school": "",
                "cv_url": None,
                "domains": ["Backend", "AI"],
                "skillset": [],
                "projects": [],
                "competitions_history": [],
            },
        )
        db.add(hustly)
    db.flush()
    return profile
