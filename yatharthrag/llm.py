"""OpenAI-compatible chat client (Groq and Ollama) with streaming, retries and a single failure type."""
import json
import logging
import math
import re
import threading
import time
from collections.abc import Iterator
from typing import TYPE_CHECKING, Literal

import httpx

from yatharthrag.config import get_settings

if TYPE_CHECKING:
    from pydantic import SecretStr

BACKOFF = (1.0, 3.0)  # two retries
RETRY_AFTER_CAP = 10.0
DEFAULT_COOLDOWN = 60.0
MAX_ROUNDS = 6
TIMEOUT = httpx.Timeout(60.0, connect=5.0)
LOCAL_TIMEOUT = httpx.Timeout(180.0, connect=5.0)  # cold model loads are slow


log = logging.getLogger("yatharthrag.llm")


class LLMUnavailable(Exception):
    def __init__(self, backend: str, detail: str):
        super().__init__(f"{backend} LLM unavailable: {detail}")
        self.backend = backend
        self.detail = detail


THINK_OPEN, THINK_CLOSE = "<think>", "</think>"


def strip_think(tokens: Iterator[str]) -> Iterator[str]:
    """Drop <think>...</think> blocks from a token stream, even when a tag is split across tokens."""
    buf, in_think = "", False
    for tok in tokens:
        buf += tok
        while True:
            if in_think:
                i = buf.find(THINK_CLOSE)
                if i < 0:
                    buf = buf[-(len(THINK_CLOSE) - 1):]
                    break
                buf, in_think = buf[i + len(THINK_CLOSE):], False
            else:
                i = buf.find(THINK_OPEN)
                if i >= 0:
                    if buf[:i]:
                        yield buf[:i]
                    buf, in_think = buf[i + len(THINK_OPEN):], True
                    continue
                keep = 0
                for n in range(min(len(THINK_OPEN) - 1, len(buf)), 0, -1):
                    if THINK_OPEN.startswith(buf[-n:]):
                        keep = n
                        break
                if len(buf) > keep:
                    yield buf[: len(buf) - keep]
                buf = buf[len(buf) - keep:]
                break
    if buf and not in_think:
        yield buf


def _sleep(seconds: float) -> None:  # module-level so tests can patch it
    time.sleep(seconds)


def _secret(v) -> str | None:
    return v.get_secret_value() if hasattr(v, "get_secret_value") else v


def _retry_after(r: httpx.Response) -> float | None:
    try:
        return max(0.0, float(r.headers["Retry-After"]))
    except (KeyError, ValueError):
        return None


class KeyPool:
    """Round-robin over API keys. A rejected key is parked for the life of the process;
    a rate-limited one is skipped for that model until its Retry-After has passed."""

    def __init__(self, keys: list[str], clock=time.monotonic):
        self.keys = keys
        self._clock = clock
        self._dead: set[int] = set()
        self._cool: dict[tuple[int, str], float] = {}
        self._next = 0
        self._lock = threading.Lock()

    @classmethod
    def parse(cls, raw: str | None) -> "KeyPool":
        return cls([k for k in re.split(r"[,\s]+", raw or "") if k])

    def __len__(self) -> int:
        return len(self.keys)

    def acquire(self, model: str) -> tuple[int, str] | float:
        """(index, key) of the next usable key, else seconds until one frees up (inf if none ever will)."""
        with self._lock:
            now, wait, n = self._clock(), math.inf, len(self.keys)
            for step in range(n):
                i = (self._next + step) % n
                if i in self._dead:
                    continue
                until = self._cool.get((i, model), 0.0)
                if until <= now:
                    self._next = (i + 1) % n
                    return i, self.keys[i]
                wait = min(wait, until - now)
            return wait

    def disable(self, i: int) -> None:
        with self._lock:
            self._dead.add(i)

    def cool(self, i: int, model: str, seconds: float) -> None:
        with self._lock:
            self._cool[(i, model)] = self._clock() + seconds

    def status(self) -> dict:
        with self._lock:
            now = self._clock()
            return {"keys": len(self.keys), "parked": len(self._dead),
                    "cooling": len({i for (i, _), t in self._cool.items() if t > now and i not in self._dead})}


_POOLS: dict[str, KeyPool] = {}


def key_pool(raw: str | None) -> KeyPool:
    raw = raw or ""
    if raw not in _POOLS:
        _POOLS[raw] = KeyPool.parse(raw)
    return _POOLS[raw]


class ChatClient:
    def __init__(self, base_url: str, api_key: "SecretStr | str | KeyPool | None", model: str, backend: str = "hosted",
                 transport: httpx.BaseTransport | None = None):
        self.base_url = base_url.rstrip("/")
        self._api_key = api_key
        self.model = model
        self.backend = backend
        self._transport = transport

    def _payload(self, messages: list[dict], temperature: float, max_tokens: int, stream: bool) -> dict:
        payload = {"model": self.model, "messages": messages, "temperature": temperature,
                   "max_tokens": max_tokens, "stream": stream}
        if "gpt-oss" in self.model:  # reasoning models: keep the hidden reasoning short
            payload["reasoning_effort"] = "low"
        elif "qwen" in self.model and self.backend == "hosted":  # Qwen 3.x on Groq: no reasoning text
            payload["reasoning_effort"] = "none"
            payload["reasoning_format"] = "hidden"
        if self.backend == "local":
            payload["keep_alive"] = "30m"  # keep the model resident between requests
        return payload

    def stream(self, messages: list[dict], temperature: float = 0.0, max_tokens: int = 600) -> Iterator[str]:
        return strip_think(self._stream(messages, temperature, max_tokens))

    def _stream(self, messages: list[dict], temperature: float, max_tokens: int) -> Iterator[str]:
        pool = self._api_key if isinstance(self._api_key, KeyPool) else None
        static = None if pool else _secret(self._api_key)
        payload = self._payload(messages, temperature, max_tokens, True)
        url = f"{self.base_url}/chat/completions"
        timeout = LOCAL_TIMEOUT if self.backend == "local" else TIMEOUT
        last, attempt = "unknown error", 0
        for _ in range(MAX_ROUNDS + (3 * len(pool) if pool else 0)):
            idx, key = None, static
            if pool is not None:
                got = pool.acquire(self.model)
                if not isinstance(got, tuple):
                    if got == math.inf:
                        raise LLMUnavailable(self.backend, "no usable API key")
                    if got > RETRY_AFTER_CAP:
                        raise LLMUnavailable(self.backend, f"all API keys rate-limited, retry in {got:.0f} s")
                    _sleep(got)
                    continue
                idx, key = got
            headers = {"Content-Type": "application/json"}
            if key:
                headers["Authorization"] = f"Bearer {key}"
            retry_after = None
            try:
                with httpx.Client(timeout=timeout, transport=self._transport) as client:
                    with client.stream("POST", url, headers=headers, json=payload) as r:
                        if pool is not None and r.status_code in (401, 403):
                            pool.disable(idx)
                            log.warning("API key %d of %d rejected (HTTP %d), parked", idx + 1, len(pool), r.status_code)
                            last = f"HTTP {r.status_code}"
                            continue
                        if pool is not None and r.status_code == 429:
                            pool.cool(idx, self.model, _retry_after(r) or DEFAULT_COOLDOWN)
                            last = "HTTP 429"
                            continue
                        if r.status_code >= 500 or r.status_code == 429:
                            last = f"HTTP {r.status_code}"
                            retry_after = _retry_after(r)
                        elif r.status_code >= 400:
                            r.read()
                            raise LLMUnavailable(self.backend, f"HTTP {r.status_code}: {r.text[:200]}")
                        else:
                            yield from self._parse(r)
                            return
            except (httpx.ConnectError, httpx.ConnectTimeout) as e:
                last = f"connection error: {type(e).__name__}"
            except httpx.HTTPError as e:  # read timeout / mid-stream failure: no retry once tokens may have flowed
                raise LLMUnavailable(self.backend, f"{type(e).__name__}: {e}") from e
            if attempt >= len(BACKOFF):
                break
            delay = BACKOFF[attempt] if retry_after is None else min(retry_after, RETRY_AFTER_CAP)
            attempt += 1
            _sleep(delay)
        raise LLMUnavailable(self.backend, last)

    @staticmethod
    def _parse(r: httpx.Response) -> Iterator[str]:
        for line in r.iter_lines():
            line = line.strip()
            if not line.startswith("data:"):
                continue
            data = line[5:].strip()
            if data == "[DONE]":
                return
            try:
                choices = json.loads(data).get("choices") or []
            except json.JSONDecodeError:
                continue
            if choices:
                tok = (choices[0].get("delta") or {}).get("content")
                if tok:
                    yield tok

    def complete(self, messages: list[dict], temperature: float = 0.0, max_tokens: int = 600) -> str:
        return "".join(self.stream(messages, temperature, max_tokens))


class FallbackClient:
    """Tries each hosted model in turn until one starts streaming."""

    def __init__(self, clients: list[ChatClient]):
        self.clients = clients
        self.model = clients[0].model
        self.backend = clients[0].backend

    def stream(self, messages: list[dict], temperature: float = 0.0, max_tokens: int = 600) -> Iterator[str]:
        last: LLMUnavailable | None = None
        for c in self.clients:
            started = False
            try:
                for tok in c.stream(messages, temperature, max_tokens):
                    started = True
                    self.model = c.model
                    yield tok
                self.model = c.model
                return
            except LLMUnavailable as e:
                if started:
                    raise
                last = e
        raise last

    def complete(self, messages: list[dict], temperature: float = 0.0, max_tokens: int = 600) -> str:
        return "".join(self.stream(messages, temperature, max_tokens))


def make_client(kind: Literal["hosted", "local"], purpose: Literal["answer", "judge"] = "answer") -> ChatClient:
    s = get_settings()
    if kind == "hosted":
        keys = key_pool(_secret(s.groq_api_key))
        if purpose == "judge":
            return ChatClient(s.groq_base_url, keys, s.groq_judge_model, backend="hosted")
        extra = [m.strip() for m in s.groq_fallback_models.split(",") if m.strip()]
        clients = [ChatClient(s.groq_base_url, keys, m, backend="hosted")
                   for m in [s.groq_answer_model, *extra]]
        return clients[0] if len(clients) == 1 else FallbackClient(clients)
    if not s.local_model_enabled:
        raise LLMUnavailable("local", "the local model is not enabled on this server")
    return ChatClient(f"{s.ollama_host.rstrip('/')}/v1", None, s.ollama_model, backend="local")
