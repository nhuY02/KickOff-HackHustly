"""Vilao Chat Completions. Only this module may send prompts outside the service."""
import json
import logging
from dataclasses import dataclass
from time import monotonic

import httpx
from httpx import Client
from openai import OpenAI

from backend.db import settings as cfg

logger = logging.getLogger("hustly.llm")


class UnsafeInput(ValueError):
    """A positive filter match must not be treated as a network failure."""


class ModelFormatError(ValueError):
    """Only fixed field names are safe to send to the application log."""


def armor(text, output):
    if not cfg.model_armor_enabled:
        return
    import google.auth
    from google.auth.transport.requests import Request

    region = cfg.model_armor_location
    template = cfg.model_armor_output_template if output else cfg.model_armor_input_template
    if not (region and template and cfg.google_cloud_project):
        raise ValueError("Model Armor chưa cấu hình")
    scopes = ["https://www.googleapis.com/auth/cloud-platform"]
    if cfg.google_application_credentials:
        creds, _ = google.auth.load_credentials_from_file(cfg.google_application_credentials, scopes=scopes)
    else:
        creds, _ = google.auth.default(scopes=scopes)
    creds.refresh(Request())
    method, key = (("sanitizeModelResponse", "modelResponseData") if output
                   else ("sanitizeUserPrompt", "userPromptData"))
    url = (f"https://modelarmor.{region}.rep.googleapis.com/v1/projects/{cfg.google_cloud_project}"
           f"/locations/{region}/templates/{template}:{method}")
    result = httpx.post(url, headers={"Authorization": f"Bearer {creds.token}"},
                        json={key: {"text": text}}, timeout=cfg.llm_timeout_seconds
                        ).raise_for_status().json()["sanitizationResult"]
    if not output and result.get("filterMatchState") == "MATCH_FOUND":
        raise UnsafeInput()
    if result.get("invocationResult") != "SUCCESS" or result.get("filterMatchState") != "NO_MATCH_FOUND":
        raise ValueError("Model Armor từ chối")


@dataclass(frozen=True)
class Turn:
    content: str
    calls: list[dict]
    tokens: int | None


class RunCancelled(Exception):
    """Raised when the user clicks Stop to cancel an in-flight LLM run."""


def chat(messages, model, *, tools=None, tool_choice="auto", on_delta=None, cancel_event=None):
    started = monotonic()
    if cancel_event is not None and cancel_event.is_set():
        raise RunCancelled()
    base = httpx.URL(cfg.llm_base_url)
    if (not cfg.llm_api_key or not model or base.scheme != "https" or not base.host
            or base.userinfo or base.query or base.fragment):
        logger.warning("LLM config invalid (model=%s)", model or "<empty>")
        raise ValueError("Cấu hình LLM chưa hợp lệ.")
    params = {"model": model, "messages": messages, "temperature": 0, "max_tokens": 1500}
    if tools:
        params.update(tools=tools, tool_choice=tool_choice)
    armor(json.dumps(messages, ensure_ascii=False), False)

    try:
        turn = _dispatch_chat(params, model, tools=tools, on_delta=on_delta, cancel_event=cancel_event)
        logger.info(
            "LLM ok model=%s stream=%s tools=%d calls=%d tokens=%s (%dms)",
            model,
            on_delta is not None,
            len(tools or []),
            len(turn.calls),
            turn.tokens if turn.tokens is not None else "n/a",
            int((monotonic() - started) * 1000),
        )
        return turn
    except RunCancelled:
        logger.info("LLM cancelled by user model=%s (%dms)", model, int((monotonic() - started) * 1000))
        raise
    except Exception as exc:
        status = getattr(exc, "status_code", None)
        if status is None and isinstance(exc, httpx.HTTPStatusError):
            status = exc.response.status_code
        logger.error(
            "LLM failed model=%s stream=%s err=%s status=%s (%dms)",
            model,
            on_delta is not None,
            type(exc).__name__,
            status,
            int((monotonic() - started) * 1000),
        )
        raise


def _dispatch_chat(params, model, *, tools=None, on_delta=None, cancel_event=None):

    if on_delta is not None:
        content_parts: list[str] = []
        raw_calls: dict[int, dict] = {}
        finish_reason = None
        tokens = None
        with OpenAI(api_key=cfg.llm_api_key, base_url=cfg.llm_base_url,
                    timeout=cfg.llm_timeout_seconds, max_retries=0,
                    http_client=Client(follow_redirects=False, timeout=cfg.llm_timeout_seconds)) as client:
            stream = client.chat.completions.create(**params, stream=True)
            for chunk in stream:
                if cancel_event is not None and cancel_event.is_set():
                    stream.close()
                    raise RunCancelled()
                if getattr(chunk, "usage", None) and getattr(chunk.usage, "total_tokens", None):
                    tokens = chunk.usage.total_tokens
                if not chunk.choices:
                    continue
                choice = chunk.choices[0]
                if choice.finish_reason:
                    finish_reason = choice.finish_reason
                delta = choice.delta
                if not delta:
                    continue
                if getattr(delta, "refusal", None):
                    raise ModelFormatError("provider.refusal")
                if delta.content:
                    content_parts.append(delta.content)
                    try:
                        on_delta(delta.content)
                    except Exception:
                        pass
                for tc in delta.tool_calls or []:
                    idx = tc.index if tc.index is not None else 0
                    slot = raw_calls.setdefault(idx, {
                        "id": "",
                        "type": "function",
                        "function": {"name": "", "arguments": ""},
                    })
                    if tc.id:
                        slot["id"] = tc.id
                    if tc.type:
                        slot["type"] = tc.type
                    if tc.function:
                        if tc.function.name:
                            slot["function"]["name"] += tc.function.name
                        if tc.function.arguments:
                            slot["function"]["arguments"] += tc.function.arguments
        if finish_reason in ("length", "content_filter"):
            raise ModelFormatError("provider.incomplete")
        full_content = "".join(content_parts)
        calls = []
        for idx in sorted(raw_calls):
            c = raw_calls[idx]
            if not tools or c["type"] != "function" or not c["id"] or not c["function"]["name"]:
                raise ModelFormatError("provider.call")
            calls.append(c)
        armor(json.dumps({"content": full_content, "tool_calls": calls}, ensure_ascii=False), True)
        if not calls and not full_content.strip():
            raise ModelFormatError("provider.empty")
        return Turn(full_content, calls, tokens)

    with OpenAI(api_key=cfg.llm_api_key, base_url=cfg.llm_base_url,
                timeout=cfg.llm_timeout_seconds, max_retries=0,
                http_client=Client(follow_redirects=False, timeout=cfg.llm_timeout_seconds)) as client:
        reply = client.chat.completions.create(**params)
    if not reply.choices:
        raise ModelFormatError("provider.choices")
    if reply.choices[0].finish_reason in ("length", "content_filter"):
        raise ModelFormatError("provider.incomplete")
    message = reply.choices[0].message
    if not message:
        raise ModelFormatError("provider.message")
    armor(message.model_dump_json(exclude_none=True), True)
    if message.refusal:
        raise ModelFormatError("provider.refusal")
    calls = []
    for call in message.tool_calls or []:
        if not tools or call.type != "function" or not call.id:
            raise ModelFormatError("provider.call")
        calls.append({"id": call.id, "type": "function", "function": {
            "name": call.function.name, "arguments": call.function.arguments}})
    if not calls and not (message.content or "").strip():
        raise ModelFormatError("provider.empty")
    return Turn(message.content or "", calls, reply.usage.total_tokens if reply.usage else None)
