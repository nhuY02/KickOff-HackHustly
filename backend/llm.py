"""Vilao Chat Completions. Only this module may send prompts outside the service."""
import json
from dataclasses import dataclass

import httpx
from httpx import Client
from openai import OpenAI

from backend.db import settings as cfg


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


def chat(messages, model, *, tools=None, tool_choice="auto"):
    base = httpx.URL(cfg.llm_base_url)
    if (not cfg.llm_api_key or not model or base.scheme != "https" or not base.host
            or base.userinfo or base.query or base.fragment):
        raise ValueError("Cấu hình LLM chưa hợp lệ.")
    params = {"model": model, "messages": messages, "temperature": 0}
    if tools:
        params.update(tools=tools, tool_choice=tool_choice)
    armor(json.dumps(messages, ensure_ascii=False), False)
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
