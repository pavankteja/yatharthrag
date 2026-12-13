"""Hybrid index: Chroma (dense, cosine) + BM25 over the same chunks."""
import json
import pickle
import re
import shutil
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import chromadb
from rank_bm25 import BM25Okapi

from yatharthrag.config import get_settings, resolve_device
from yatharthrag.types import Chunk

COLLECTION = "chunks"


def tokenize(text: str) -> list[str]:
    return [t for t in re.split(r"\W+", text.lower()) if t]


@lru_cache(maxsize=1)
def _model():
    from sentence_transformers import SentenceTransformer

    return SentenceTransformer(get_settings().embed_model, device=resolve_device())


def embed_documents(texts: list[str]) -> list[list[float]]:
    return _model().encode(texts, batch_size=32, normalize_embeddings=True, show_progress_bar=False).tolist()


def embed_query(text: str) -> list[float]:
    prefixed = get_settings().query_prefix + text
    return _model().encode([prefixed], normalize_embeddings=True, show_progress_bar=False)[0].tolist()


@dataclass
class Index:
    chunks: dict[str, Chunk]
    bm25: BM25Okapi
    bm25_ids: list[str]
    chroma: "chromadb.Collection"


def _release_chroma() -> None:
    import gc

    from chromadb.api.shared_system_client import SharedSystemClient

    SharedSystemClient.clear_system_cache()
    gc.collect()


def build_index(chunks: list[Chunk], index_dir: Path) -> None:
    index_dir = Path(index_dir)
    if index_dir.exists():
        _release_chroma()  # Windows keeps the sqlite file locked while a client is alive
        shutil.rmtree(index_dir)
    index_dir.mkdir(parents=True)

    with (index_dir / "chunks.jsonl").open("w", encoding="utf-8") as f:
        for c in chunks:
            f.write(c.model_dump_json() + "\n")

    ids = [c.chunk_id for c in chunks]
    with (index_dir / "bm25.pkl").open("wb") as f:
        pickle.dump({"ids": ids, "tokens": [tokenize(c.text) for c in chunks]}, f)

    client = chromadb.PersistentClient(path=str(index_dir / "chroma"))
    col = client.create_collection(COLLECTION, metadata={"hnsw:space": "cosine"})
    step = 256
    for i in range(0, len(chunks), step):
        part = chunks[i : i + step]
        col.add(
            ids=[c.chunk_id for c in part],
            embeddings=embed_documents([c.text for c in part]),
            documents=[c.text for c in part],
            metadatas=[{"doc_id": c.doc_id, "collection": c.collection, "page_start": c.page_start} for c in part],
        )
    del col, client
    _release_chroma()


def load_index(index_dir: Path) -> Index:
    index_dir = Path(index_dir)
    chunks: dict[str, Chunk] = {}
    with (index_dir / "chunks.jsonl").open(encoding="utf-8") as f:
        for line in f:
            if line.strip():
                c = Chunk.model_validate_json(line)
                chunks[c.chunk_id] = c
    with (index_dir / "bm25.pkl").open("rb") as f:
        data = pickle.load(f)
    client = chromadb.PersistentClient(path=str(index_dir / "chroma"))
    return Index(
        chunks=chunks,
        bm25=BM25Okapi(data["tokens"]),
        bm25_ids=data["ids"],
        chroma=client.get_collection(COLLECTION),
    )
