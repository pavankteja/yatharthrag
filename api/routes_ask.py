"""POST /v1/ask and POST /v1/ask/stream."""
import dataclasses
import json
import logging
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, field_validator
from sse_starlette.sse import EventSourceResponse
from starlette.concurrency import iterate_in_threadpool

from api.deps import AppState, User, current_user, get_state, limiter, rate_limit_value
from yatharthrag.llm import LLMUnavailable
from yatharthrag.pipeline import AskResponse, SourcesEvent, StageEvent, run_pipeline

log = logging.getLogger("yatharthrag.api")
router = APIRouter(prefix="/v1", tags=["ask"])


class AskRequest(BaseModel):
    question: str
    model: Literal["hosted", "local"] = "hosted"
    retrieval: Literal["dense", "bm25", "hybrid", "hybrid_rerank"] = "hybrid_rerank"

    @field_validator("question")
    @classmethod
    def _not_blank(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("question must not be empty")
        if len(v) > 50_000:  # payload sanity only; the pipeline truncates to max_question_chars itself
            raise ValueError("question too large")
        return v


def _unavailable(e: LLMUnavailable) -> dict:
    return {"backend": e.backend, "message": e.detail}


@router.post("/ask", response_model=AskResponse, responses={503: {"description": "LLM backend unavailable"}})
@limiter.limit(rate_limit_value)
def ask(request: Request, response: Response, body: AskRequest, user: User = Depends(current_user),
        state: AppState = Depends(get_state)):
    """Run the full pipeline and return the final AskResponse. 503 `{detail: {backend, message}}` if the LLM is down."""
    final = None
    try:
        for item in run_pipeline(body.question, user.role, body.model, body.retrieval, state.pipeline):
            if isinstance(item, AskResponse):
                final = item
    except LLMUnavailable as e:
        raise HTTPException(503, detail=_unavailable(e))
    assert final is not None
    response.headers["X-Request-ID"] = final.request_id
    return final


def _sse(event: str, data) -> dict:
    return {"event": event, "data": json.dumps(data, ensure_ascii=False)}


@router.post("/ask/stream", response_class=EventSourceResponse)
@limiter.limit(rate_limit_value)
async def ask_stream(request: Request, body: AskRequest, user: User = Depends(current_user),
                     state: AppState = Depends(get_state)):
    """Server-sent events for the live pipeline trace. Body is the same as /v1/ask.

    Events, in order of arrival:
    - `stage`: `{stage, status: running|done|blocked|skipped|error, ms, detail}` (many)
    - `sources`: `{sources: {"S1": {label, chunk_id, doc_id, page}, ...}}`, once, before generation
    - `token`: `{text}`. PROVISIONAL raw model output (with `[S1]` style ids).
    - `done`: the full AskResponse. **The client MUST replace all streamed token text with `done.answer`**:
      citation validation may rewrite or discard the streamed text (e.g. refusal).
    - `error`: `{backend, message}` when the LLM backend is down or an unexpected failure occurs
      (no stack traces; details stay in the server log). The stream ends after `error`.

    Citations are in `sources` (S-id map) and in `done.citations`.
    """
    async def events():
        try:
            gen = run_pipeline(body.question, user.role, body.model, body.retrieval, state.pipeline)
            async for item in iterate_in_threadpool(gen):
                if isinstance(item, AskResponse):
                    yield {"event": "done", "data": item.model_dump_json()}
                elif isinstance(item, SourcesEvent):
                    yield _sse("sources", {"sources": item.sources})
                elif isinstance(item, StageEvent):
                    yield _sse("stage", dataclasses.asdict(item))
                else:
                    yield _sse("token", {"text": item})
        except LLMUnavailable as e:
            yield _sse("error", _unavailable(e))
        except Exception:
            log.exception("stream failed")
            yield _sse("error", {"backend": None, "message": "internal error"})

    return EventSourceResponse(events())
