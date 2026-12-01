"""P7.16: stream_ollama must treat Ollama chat chunks as INCREMENTAL deltas.

Ollama's /api/chat streaming sends each chunk's message.content as only the
newly generated token(s). The original parser assumed cumulative content and
computed `delta = content[len(last_content):]`, which silently ate characters
at every chunk boundary (e.g. "python" after "```" emitted "hon", shorter
chunks were dropped entirely) — the dogfood "garbage answer" defect.
"""
import json

import pytest

import main


def _chunk(content: str, done: bool = False, **extra) -> str:
    d = {
        "model": "fake-model",
        "created_at": "2026-01-01T00:00:00Z",
        "message": {"role": "assistant", "content": content},
        "done": done,
    }
    d.update(extra)
    return json.dumps(d)


class _FakeResponse:
    """Minimal stand-in for httpx streaming response."""

    status_code = 200

    def __init__(self, lines):
        self._lines = lines

    async def aiter_lines(self):
        for line in self._lines:
            yield line

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False


class _FakeClient:
    """httpx.AsyncClient stand-in: itself an async CM (main.py uses
    `async with httpx.AsyncClient(...) as client`), whose .stream() returns
    the streaming response."""

    def __init__(self, lines):
        self._lines = lines

    def stream(self, method, url, json=None):  # noqa: ARG002 - httpx signature
        return _FakeResponse(self._lines)

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False


@pytest.mark.asyncio
async def test_incremental_chunks_reassemble_to_full_text(monkeypatch):
    # Deliberately adversarial lengths: "python" (6) after "```" (3), then a
    # shorter chunk, then a repeat of an earlier token — the cumulative-diff
    # bug mangles or drops each of these.
    lines = [
        _chunk("```"),
        _chunk("python"),
        _chunk("!"),
        _chunk(" ```"),
        _chunk("", done=True, eval_count=42, prompt_eval_count=62),
    ]
    monkeypatch.setattr(main.httpx, "AsyncClient", lambda **kw: _FakeClient(lines))

    frames = [f async for f in main.stream_ollama(
        [{"role": "user", "content": "hi"}], "fake-model")]

    texts = []
    usage = None
    for f in frames:
        payload = f[len("data: "):].strip()
        if payload == "[DONE]":
            continue
        obj = json.loads(payload)
        if obj.get("type") == "text":
            texts.append(obj["text"])
        elif obj.get("type") == "usage":
            usage = obj["usage"]

    assert "".join(texts) == "```python! ```"
    # usage must come from Ollama's real counters, not len(content)//4 guesses
    assert usage is not None and usage["completion_tokens"] == 42
    assert usage["prompt_tokens"] == 62
    assert frames[-1].strip() == "data: [DONE]"
