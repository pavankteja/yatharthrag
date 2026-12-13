"""FastAPI app factory. `uvicorn api.main:app`."""
import json
import logging
import os
import threading
import uuid
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from slowapi.errors import RateLimitExceeded

from api import routes_ask, routes_auth, routes_eval, routes_sources
from api.deps import AppState, limiter
from yatharthrag.config import Settings, get_settings

log = logging.getLogger("yatharthrag.api")


def check_secret(settings: Settings) -> None:
    if settings.jwt_secret == "change-me":
        if os.environ.get("YATHARTHRAG_ENV", "").lower() == "production":
            raise RuntimeError("JWT_SECRET is the default 'change-me'; refusing to start in production")
        log.warning("*** JWT_SECRET is the default 'change-me': tokens are forgeable. Set JWT_SECRET in .env. ***")


DEMO_QUESTIONS = ("What is the timeline for reporting fraud to RBI?",
                  "Can a customer pledge Bitcoin for an overdraft?")


def _prime(retriever) -> None:
    for q in DEMO_QUESTIONS:
        try:
            retriever.search(q, "hybrid_rerank", {"regulatory", "public"})
        except Exception:
            log.exception("priming search failed")


def _build_state() -> AppState:
    from yatharthrag.audit import AuditLog
    from yatharthrag.config import resolve_device
    from yatharthrag.index import load_index
    from yatharthrag.llm import make_client
    from yatharthrag.pipeline import PipelineDeps
    from yatharthrag.retrieve import Retriever

    s = get_settings()
    index = load_index(s.index_dir)
    retriever = Retriever(index, s.rerank_model)
    retriever.load_scores(s.data_dir / "rerank_cache.json")
    retriever.warmup()
    threading.Thread(target=_prime, args=(retriever,), daemon=True).start()
    manifest = json.loads((s.index_dir / "manifest.json").read_text(encoding="utf-8"))
    return AppState(
        pipeline=PipelineDeps(retriever, make_client, AuditLog(s.log_dir / "audit.sqlite"), s),
        chunks=index.chunks,
        sources=json.loads((s.data_dir / "sources.json").read_text(encoding="utf-8")),
        chunk_counts={d["doc_id"]: d["chunks"] for d in manifest["docs"]},
        users=json.loads((s.data_dir / "users.json").read_text(encoding="utf-8")),
        device=resolve_device())


def create_app(deps_override: AppState | None = None) -> FastAPI:
    check_secret(deps_override.pipeline.settings if deps_override else get_settings())

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        if deps_override is None:
            app.state.rc = _build_state()
        yield

    app = FastAPI(title="YatharthRAG API", version="1.0", lifespan=lifespan,
                  description="Compliance RAG assistant. Every answer cites [doc para page] or refuses.")
    if deps_override is not None:
        app.state.rc = deps_override
    limiter.reset()
    app.state.limiter = limiter

    @app.exception_handler(RateLimitExceeded)
    async def _rate_limited(request: Request, exc: RateLimitExceeded):
        return JSONResponse({"detail": f"rate limit exceeded: {exc.detail}"}, status_code=429,
                            headers={"Retry-After": "60"})

    @app.middleware("http")
    async def _request_id(request: Request, call_next):
        rid = str(uuid.uuid4())
        response = await call_next(request)
        response.headers.setdefault("X-Request-ID", rid)
        return response

    settings = deps_override.pipeline.settings if deps_override else get_settings()
    origins = [o.strip() for o in settings.cors_origins.split(",") if o.strip()]
    app.add_middleware(CORSMiddleware, allow_origins=origins, allow_methods=["*"], allow_headers=["*"],
                       expose_headers=["X-Request-ID"])

    app.include_router(routes_auth.router)
    app.include_router(routes_ask.router)
    app.include_router(routes_sources.router)
    app.include_router(routes_eval.router)
    return app


app = create_app()
