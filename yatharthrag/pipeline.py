"""The ask pipeline: pii -> injection -> route -> retrieve -> rerank -> gate -> generate -> validate -> audit."""
import hashlib
import re
import sys
import time
import uuid
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from typing import Any, Literal

from pydantic import BaseModel, Field

from yatharthrag.audit import AuditLog
from yatharthrag.config import Settings
from yatharthrag.generate import NOT_FOUND, Citation, build_prompt, parse_citations_ex
from yatharthrag.llm import LLMUnavailable
from yatharthrag.retrieve import ROLE_COLLECTIONS, Hit
from yatharthrag.safety import check_injection, mask_pii

REFUSAL_TEXT = "Not found in the indexed sources."
BLOCKED_TEXT = "This request was blocked by the safety filter."


@dataclass
class StageEvent:
    stage: str
    status: Literal["running", "done", "blocked", "skipped", "error"]
    ms: float | None = None
    detail: dict = field(default_factory=dict)


@dataclass
class SourcesEvent:
    """Emitted before generation: S-id -> {label, chunk_id, doc_id, page}, so a UI can render [S1] live."""
    sources: dict[str, dict]


class AskResponse(BaseModel):
    request_id: str
    masked_question: str
    pii_found: list[dict] = Field(default_factory=list)
    blocked: bool = False
    block_reason: str | None = None
    intent: str = "answer"
    refused: bool = False
    refusal_reason: str | None = None
    answer: str = ""
    citations: list[Citation] = Field(default_factory=list)
    retrieved: list[dict] = Field(default_factory=list)
    trace: list[dict] = Field(default_factory=list)
    model: str | None = None
    latency_ms: float = 0.0


@dataclass
class PipelineDeps:
    retriever: Any
    chat_factory: Callable[[str], Any]
    audit: AuditLog
    settings: Settings


def _retrieved(hits: list[Hit]) -> list[dict]:
    return [{"chunk_id": h.chunk.chunk_id, "doc_id": h.chunk.doc_id, "label": h.chunk.label,
             "rerank_score": h.rerank_score, "bm25_rank": h.bm25_rank, "dense_rank": h.dense_rank}
            for h in hits]


def run_pipeline(question: str, role: str, model: Literal["hosted", "local"] = "hosted",
                 retrieval: str = "hybrid_rerank", deps: PipelineDeps | None = None
                 ) -> Iterator[StageEvent | SourcesEvent | str | AskResponse]:
    """Run the pipeline, yielding StageEvent / SourcesEvent / str tokens and finally one AskResponse.

    Streaming contract: streamed tokens are PROVISIONAL. They are raw model output (with [S1] style ids)
    and may be discarded by citation validation. The final AskResponse.answer is authoritative, so
    consumers MUST replace the streamed text with `final.answer` on completion. A `validate` stage event
    precedes the final response. On LLMUnavailable a generate "error" event is emitted, an audit row is
    written (error="llm_unavailable:<backend>"), and the exception is re-raised.
    """
    assert deps is not None, "deps required"
    s = deps.settings
    t0 = time.perf_counter()
    request_id = str(uuid.uuid4())
    model_name = s.groq_answer_model if model == "hosted" else s.ollama_model
    trace: list[dict] = []
    stage_ms: dict[str, float] = {}
    st: dict[str, Any] = {"masked": "", "pii": [], "hits": [], "blocked": False, "block_rule": None,
                          "refused": False, "reason": None}

    def ev(stage, status, ms=None, detail=None) -> StageEvent:
        e = StageEvent(stage, status, None if ms is None else round(ms, 1), detail or {})
        if status != "running":
            trace.append({"stage": stage, "status": status, "ms": e.ms, "detail": e.detail})
            if ms is not None:
                stage_ms[stage] = e.ms
        return e

    def write_audit(used_model: str | None, error: str | None = None) -> None:
        latency = (time.perf_counter() - t0) * 1000
        deps.audit.write({
            "request_id": request_id, "role": role,
            "question_sha256": hashlib.sha256(st["masked"].encode("utf-8")).hexdigest(),
            "intent": "answer", "chunk_ids": [h.chunk.chunk_id for h in st["hits"]],
            "blocked": st["blocked"], "block_rule": st["block_rule"], "refused": st["refused"],
            "refusal_reason": st["reason"], "model": used_model, "latency_ms": round(latency, 1),
            "stage_ms": dict(stage_ms), "pii_types": sorted({f.get("type") for f in st["pii"]}),
            "error": error,
        })

    def finish(answer: str, citations: list[Citation], used_model: str | None) -> Iterator[Any]:
        t = time.perf_counter()
        yield StageEvent("audit", "running")
        write_audit(used_model)
        yield ev("audit", "done", (time.perf_counter() - t) * 1000)
        yield AskResponse(
            request_id=request_id, masked_question=st["masked"], pii_found=st["pii"],
            blocked=st["blocked"], block_reason=st["block_rule"], refused=st["refused"],
            refusal_reason=st["reason"], answer=answer, citations=citations,
            retrieved=_retrieved(st["hits"]), trace=trace, model=used_model,
            latency_ms=round((time.perf_counter() - t0) * 1000, 1))

    def refuse(reason: str) -> Iterator[Any]:
        st["refused"], st["reason"] = True, reason
        yield from finish(REFUSAL_TEXT, [], model_name)

    # 1. PII mask (truncate first so oversized input never reaches the maskers or the model)
    yield StageEvent("pii", "running")
    t = time.perf_counter()
    # Mask first so an identifier straddling the limit is never cut into an unmaskable fragment, then
    # truncate the masked text. The raw input is capped at 4x the limit to bound regex work.
    masked = mask_pii(question[: s.max_question_chars * 4])
    truncated = len(question) > s.max_question_chars * 4 or len(masked.text) > s.max_question_chars
    masked.text = masked.text[: s.max_question_chars]
    st["masked"], st["pii"] = masked.text, masked.found
    detail = {"found": sorted({f.get("type") for f in masked.found}), "count": len(masked.found)}
    if truncated:
        detail["truncated"] = True
    yield ev("pii", "done", (time.perf_counter() - t) * 1000, detail)

    # 2. injection
    yield StageEvent("injection", "running")
    t = time.perf_counter()
    inj = check_injection(masked.text)
    if inj.blocked:
        st["blocked"], st["block_rule"] = True, inj.rule
        yield ev("injection", "blocked", (time.perf_counter() - t) * 1000, {"rule": inj.rule})
        yield from finish(BLOCKED_TEXT, [], None)
        return
    yield ev("injection", "done", (time.perf_counter() - t) * 1000)

    # 3. route (P2 classifier later; always answer)
    yield ev("route", "skipped", 0.0, {"intent": "answer"})

    # 4. retrieve + 5. rerank
    yield StageEvent("retrieve", "running")
    collections = ROLE_COLLECTIONS.get(role, {"public"})  # unknown role gets the least privilege
    hits, rtrace = deps.retriever.search(masked.text, retrieval, collections, 5)
    st["hits"] = hits
    ms = rtrace.get("ms", {})
    yield ev("retrieve", "done", sum(ms.get(k, 0.0) for k in ("bm25", "dense", "fuse")),
             {"mode": retrieval, "bm25": rtrace.get("bm25"), "dense": rtrace.get("dense"),
              "fused": rtrace.get("fused"), "collections": sorted(collections)})
    gated = retrieval == "hybrid_rerank"
    if gated:
        yield StageEvent("rerank", "running")
        top = hits[0].rerank_score if hits else None
        yield ev("rerank", "done", ms.get("rerank", 0.0),
                 {"top_score": None if top is None else round(top, 4), "tau": s.tau, "kept": len(hits)})
        if top is None or top < s.tau:
            yield from refuse("below_threshold")
            return
    else:
        yield ev("rerank", "skipped", 0.0, {"note": f"retrieval={retrieval} has no rerank score; "
                                                    "threshold gate skipped"})
        if not hits:
            yield from refuse("not_found_in_sources")
            return

    # 6. generate (tokens are provisional) + 7. validate
    yield SourcesEvent({f"S{i}": {"label": h.chunk.label, "chunk_id": h.chunk.chunk_id, "doc_id": h.chunk.doc_id,
                                  "page": h.chunk.page_start} for i, h in enumerate(hits, 1)})
    yield StageEvent("generate", "running")
    t = time.perf_counter()
    used_model = model_name
    parts: list[str] = []
    try:
        client = deps.chat_factory(model)
        used_model = getattr(client, "model", model_name)
        for tok in client.stream(build_prompt(masked.text, hits), temperature=0.0):
            parts.append(tok)
            yield tok
        used_model = getattr(client, "model", model_name)
    except LLMUnavailable as e:
        yield ev("generate", "error", (time.perf_counter() - t) * 1000, {"backend": e.backend, "error": e.detail})
        try:
            write_audit(used_model, f"llm_unavailable:{e.backend}")
        except Exception as audit_err:  # never let an audit failure mask the LLMUnavailable
            print(f"audit write failed for request {request_id}: {audit_err!r}", file=sys.stderr)
        raise
    raw = "".join(parts).strip()
    yield ev("generate", "done", (time.perf_counter() - t) * 1000, {"model": used_model, "chars": len(raw)})

    yield StageEvent("validate", "running")
    t = time.perf_counter()
    text, cites, dropped = parse_citations_ex(raw, hits)
    not_found = raw.strip(" .\n\t*").upper().startswith(NOT_FOUND)
    reason = "not_found_in_sources" if not_found else (None if cites else "no_valid_citation")
    yield ev("validate", "done", (time.perf_counter() - t) * 1000,
             {"valid": len(cites), "dropped": dropped,
              "outcome": "refused" if reason else "answered", "reason": reason})
    if reason:
        st["refused"], st["reason"] = True, reason
        yield from finish(REFUSAL_TEXT, [], used_model)
        return
    yield from finish(text, cites, used_model)


def demo(question: str, model: str = "hosted", role: str = "staff", retrieval: str = "hybrid_rerank") -> None:
    """Run the real pipeline on the real index and print the stage events, answer and citations."""
    from yatharthrag.config import get_settings
    from yatharthrag.index import load_index
    from yatharthrag.llm import make_client
    from yatharthrag.retrieve import Retriever

    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    s = get_settings()
    t = time.perf_counter()
    retriever = Retriever(load_index(s.index_dir), s.rerank_model)
    if hasattr(retriever, "warmup"):
        retriever.warmup()
    print(f"[load+warmup {(time.perf_counter() - t) * 1000:.0f} ms]")
    deps = PipelineDeps(retriever, make_client, AuditLog(s.log_dir / "audit.sqlite"), s)
    final = None
    streaming = False
    try:
        for item in run_pipeline(question, role, model, retrieval, deps):
            if isinstance(item, str):
                if not streaming:
                    print("answer> ", end="")
                    streaming = True
                print(item, end="", flush=True)
            elif isinstance(item, SourcesEvent):
                print("sources:", {k: v["label"] for k, v in item.sources.items()})
            elif isinstance(item, StageEvent):
                if streaming:
                    print()
                    streaming = False
                if item.status != "running":
                    print(f"[{item.stage:9s} {item.status:7s} {item.ms if item.ms is not None else '-':>8} ms] "
                          f"{item.detail or ''}")
            else:
                final = item
    except LLMUnavailable as e:
        print(f"\nLLM unavailable: {e}")
        return
    assert final is not None
    print(f"\nQ (masked): {final.masked_question}")
    if final.blocked:
        print(f"BLOCKED: {final.block_reason}")
    if final.refused:
        print(f"REFUSED: {final.refusal_reason}")
    print(f"ANSWER: {final.answer}")
    for c in final.citations:
        print(f"  cite {c.doc_id} para {c.para} p.{c.page} score={c.score:.3f}  {c.title}")
    print(f"model={final.model} latency={final.latency_ms:.0f} ms; retrieved:")
    for r in final.retrieved:
        score = r["rerank_score"]
        print(f"  {r['label']} rerank={'-' if score is None else f'{score:.3f}'}")
