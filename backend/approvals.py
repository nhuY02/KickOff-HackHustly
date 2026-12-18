"""Shared pending records for private and team actions."""
from datetime import datetime, timezone
from time import time
from typing import Any

from fastapi import HTTPException

from backend.db import settings
from backend.evidence import uid


def create_approval(
    state: dict[str, Any],
    run_id: str,
    tool: str,
    before: Any,
    after: Any,
    reason: str,
    payload: dict[str, Any],
    prefix: str = "appr",
) -> dict[str, Any]:
    approval_id = f"{prefix}-{uid()}"
    expires_ts = time() + settings.approval_ttl_minutes * 60
    expires_iso = datetime.fromtimestamp(expires_ts, tz=timezone.utc).isoformat()
    record = {
        "approval_id": approval_id,
        "run_id": run_id,
        "tool": tool,
        "before": before,
        "after": after,
        "reason": reason,
        "expires_at": expires_iso,
        "expires_ts": expires_ts,
        "executed": False,
        "payload": payload,
    }
    state["approvals"][approval_id] = record
    return {
        "type": "approval",
        "approval_id": approval_id,
        "tool": tool,
        "before": before,
        "after": after,
        "reason": reason,
        "expires_at": expires_iso,
    }


def pending(state, approval_id):
    record = state["approvals"].get(approval_id)
    if not record:
        raise HTTPException(404, "Không tìm thấy đề xuất duyệt.")
    if record["executed"]:
        raise HTTPException(409, "Đề xuất này đã được xử lý trước đó.")
    if time() > record["expires_ts"]:
        raise HTTPException(410, "Đề xuất đã hết hạn duyệt.")
    return record


def approval_card(record):
    return {"type": "approval", **{key: record[key] for key in
            ("approval_id", "tool", "before", "after", "reason", "expires_at")}}
