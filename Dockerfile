# YatharthRAG API image: CPU torch, models and index baked in so the container starts ready, no network at runtime.
FROM python:3.12-slim AS base

COPY --from=ghcr.io/astral-sh/uv:0.13.8 /uv /usr/local/bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PROJECT_ENVIRONMENT=/app/.venv \
    PYTHONUNBUFFERED=1 HF_HOME=/opt/hf DEVICE=cpu
WORKDIR /app

# 1. dependencies (cached until pyproject.toml / uv.lock change). The torch markers in pyproject.toml pick the CPU wheel on Linux.
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

# 2. bake the two Hugging Face models into the image
RUN /app/.venv/bin/python -c "\
from sentence_transformers import SentenceTransformer, CrossEncoder; \
SentenceTransformer('BAAI/bge-small-en-v1.5'); CrossEncoder('BAAI/bge-reranker-base')"

# 3. project code and the data the service reads at runtime
COPY yatharthrag ./yatharthrag
COPY api ./api
COPY scripts/render_readme.py ./scripts/render_readme.py
COPY eval ./eval
COPY data/raw ./data/raw
COPY data/sources.json data/users.json data/tau.json data/rerank_cache.json ./data/
RUN uv sync --frozen --no-dev

# 4. build the index at image build time (offline: models are already in HF_HOME)
RUN HF_HUB_OFFLINE=1 /app/.venv/bin/python -m yatharthrag.ingest

# 5. run as non-root; logs/ holds the audit database and Chroma needs a writable index/
RUN useradd --system --uid 10001 --home-dir /app yatharthrag \
    && mkdir -p /app/logs && chown -R yatharthrag /app/logs /app/index
USER yatharthrag
ENV PATH="/app/.venv/bin:$PATH" HF_HUB_OFFLINE=1
EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=5s --start-period=60s --retries=5 \
    CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://localhost:8000/v1/health', timeout=4).status==200 else 1)"
CMD ["sh", "-c", "exec uvicorn api.main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips '*'"]
