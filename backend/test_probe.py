"""Offline protocol checks only. These do not constitute a live B1b pass."""
import json
from unittest import TestCase
from unittest.mock import patch

import httpx

from backend.db import settings
from backend.llm import ModelFormatError
from backend.probe import probe


class ProbeTests(TestCase):
    def setUp(self):
        self.enterContext(patch.multiple(settings, llm_base_url="https://model.test/v1",
                          llm_model_writer="test", llm_api_key="test", model_armor_enabled=False))
        self.enterContext(patch("builtins.print"))

    def transport(self, handler):
        self.enterContext(patch("backend.llm.Client",
                          side_effect=lambda **kw: httpx.Client(transport=httpx.MockTransport(handler))))

    def test_probe_roundtrip(self):
        calls = []

        def reply(request):
            params = json.loads(request.content)
            calls.append(params)
            if len(calls) == 1:
                call = {"id": "call1", "type": "function",
                        "function": {"name": "lookup_demo_code", "arguments": "{}"}}
                message = {"role": "assistant", "content": None, "tool_calls": [call]}
            else:
                result = params["messages"][-1]
                self.assertEqual(result["role"], "tool")
                self.assertEqual(result["tool_call_id"], "call1")
                message = {"role": "assistant", "content": json.loads(result["content"])["code"]}
            return httpx.Response(200, json={"choices": [{"index": 0, "message": message,
                                   "finish_reason": "tool_calls" if len(calls) == 1 else "stop"}]})

        self.transport(reply)
        probe()
        self.assertEqual(len(calls), 2)

    def test_missing_choices_is_not_a_pass(self):
        self.transport(lambda r: httpx.Response(200, json={"error": "example"}))
        with self.assertRaisesRegex(ModelFormatError, "provider.choices"):
            probe()

    def test_plain_text_is_not_a_tool_call(self):
        self.transport(lambda r: httpx.Response(200, json={"choices": [{"index": 0,
            "message": {"role": "assistant", "content": "lookup_demo_code()"}, "finish_reason": "stop"}]}))
        with self.assertRaisesRegex(RuntimeError, "missing tool_calls"):
            probe()
