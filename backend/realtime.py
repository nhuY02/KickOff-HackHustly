"""Lightweight in-memory pub/sub broker for realtime Team & Notification SSE streams."""
from __future__ import annotations

import asyncio
from collections import defaultdict
import threading
from typing import Any


class RealtimeBroker:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._user_subs: dict[str, set[tuple[asyncio.AbstractEventLoop, asyncio.Queue]]] = defaultdict(set)
        self._team_subs: dict[str, set[tuple[asyncio.AbstractEventLoop, asyncio.Queue]]] = defaultdict(set)

    def subscribe_user(self, user_id: str) -> tuple[asyncio.AbstractEventLoop, asyncio.Queue]:
        loop = asyncio.get_running_loop()
        q: asyncio.Queue = asyncio.Queue(maxsize=64)
        with self._lock:
            self._user_subs[user_id].add((loop, q))
        return loop, q

    def unsubscribe_user(self, user_id: str, sub: tuple[asyncio.AbstractEventLoop, asyncio.Queue]) -> None:
        with self._lock:
            self._user_subs[user_id].discard(sub)
            if not self._user_subs[user_id]:
                self._user_subs.pop(user_id, None)

    def subscribe_team(self, team_id: str) -> tuple[asyncio.AbstractEventLoop, asyncio.Queue]:
        loop = asyncio.get_running_loop()
        q: asyncio.Queue = asyncio.Queue(maxsize=64)
        with self._lock:
            self._team_subs[team_id].add((loop, q))
        return loop, q

    def unsubscribe_team(self, team_id: str, sub: tuple[asyncio.AbstractEventLoop, asyncio.Queue]) -> None:
        with self._lock:
            self._team_subs[team_id].discard(sub)
            if not self._team_subs[team_id]:
                self._team_subs.pop(team_id, None)

    def _dispatch(self, subs: list[tuple[asyncio.AbstractEventLoop, asyncio.Queue]], event: str, data: Any) -> None:
        for loop, q in subs:
            if loop.is_closed():
                continue

            def _put(queue=q, payload=(event, data)) -> None:
                try:
                    queue.put_nowait(payload)
                except asyncio.QueueFull:
                    pass

            try:
                loop.call_soon_threadsafe(_put)
            except RuntimeError:
                pass

    def publish_user(self, user_id: str, event: str, data: dict[str, Any]) -> None:
        with self._lock:
            subs = list(self._user_subs.get(user_id, ()))
        self._dispatch(subs, event, data)

    def publish_team(self, team_id: str, event: str, data: dict[str, Any]) -> None:
        with self._lock:
            subs = list(self._team_subs.get(team_id, ()))
        self._dispatch(subs, event, data)


broker = RealtimeBroker()
