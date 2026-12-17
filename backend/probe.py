"""B1b: verify native tool calls and use of a previously unknown tool result."""
import json
import secrets

from backend.db import settings
from backend.llm import ModelFormatError, chat


def probe():
    tool = {"type": "function", "function": {
        "name": "lookup_demo_code", "description": "Look up the current synthetic test code.",
        "parameters": {"type": "object", "properties": {}, "additionalProperties": False},
    }}
    messages = [
        {"role": "system", "content": "Use lookup_demo_code once to obtain the code. "
         "After receiving its result reply with only the exact code. Never guess."},
        {"role": "user", "content": "What is the current synthetic test code?"},
    ]
    first = chat(messages, settings.llm_model_writer, tools=[tool],
                 tool_choice={"type": "function", "function": {"name": "lookup_demo_code"}})
    if len(first.calls) != 1:
        raise RuntimeError("missing tool_calls")
    call = first.calls[0]
    if call["function"]["name"] != "lookup_demo_code" or json.loads(call["function"]["arguments"]) != {}:
        raise RuntimeError("invalid tool call")
    print("B1b: native tool_calls OK", flush=True)
    code = secrets.token_hex(6)
    messages.extend([
        {"role": "assistant", "content": first.content or None, "tool_calls": first.calls},
        {"role": "tool", "tool_call_id": call["id"], "content": json.dumps({"code": code})},
    ])
    second = chat(messages, settings.llm_model_writer, tools=[tool])
    if second.calls or code not in second.content:
        raise RuntimeError("tool result not confirmed")
    print("B1b: round-trip OK. Tokens:", first.tokens, second.tokens)


if __name__ == "__main__":
    try:
        probe()
    except Exception as exc:
        print("B1b failed:", type(exc).__name__, getattr(exc, "status_code", None),
              str(exc) if type(exc) in (RuntimeError, ModelFormatError) else "")
        raise SystemExit(1) from None
