"""Retrieval: dense, BM25, RRF hybrid, and cross-encoder re-rank, with a pre-ranking role filter."""
import json
import math
import threading
import time
from collections import OrderedDict
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Literal

import numpy as np

import torch

from yatharthrag.config import resolve_device
from yatharthrag.index import Index, embed_query, tokenize
from yatharthrag.types import Chunk

Mode = Literal["dense", "bm25", "hybrid", "hybrid_rerank"]

ROLE_COLLECTIONS: dict[str, set[str]] = {
    "staff": {"regulatory", "public"},
    "compliance": {"regulatory", "public"},
    "customer": {"public"},
}

CANDIDATES = 20
RRF_K = 60


@dataclass
class Hit:
    chunk: Chunk
    dense_rank: int | None
    bm25_rank: int | None
    rrf: float
    rerank_score: float | None


def rrf(rankings: list[list[str]], k: int = RRF_K) -> list[tuple[str, float]]:
    """Reciprocal rank fusion: score(id) = sum over rankings of 1/(k + rank), rank starting at 1."""
    scores: dict[str, float] = {}
    for ranking in rankings:
        for pos, cid in enumerate(ranking, start=1):
            scores[cid] = scores.get(cid, 0.0) + 1.0 / (k + pos)
    return sorted(scores.items(), key=lambda kv: -kv[1])


@lru_cache(maxsize=2)
def _cross_encoder(name: str):
    from sentence_transformers import CrossEncoder

    device = resolve_device()
    kwargs = {"torch_dtype": torch.float16} if device.startswith("cuda") else {}
    return CrossEncoder(name, device=device, max_length=512, model_kwargs=kwargs)


def _sigmoid(x: float) -> float:
    return 1.0 / (1.0 + math.exp(-x))


def rerank_scores(model, pairs: list[tuple[str, str]]) -> list[float]:
    """Cross-encoder relevance probabilities in [0, 1].

    CrossEncoder.predict() applies its own default activation (a Sigmoid for single-label
    models), so we request raw logits with an Identity activation and apply the sigmoid
    exactly once here. This is explicit and does not depend on the library default."""
    logits = model.predict(pairs, activation_fn=torch.nn.Identity(), show_progress_bar=False)
    probs = [_sigmoid(float(x)) for x in logits]
    assert all(0.0 <= p <= 1.0 for p in probs)
    return probs


class Retriever:
    CACHE_SIZE = 20_000

    def __init__(self, index: Index, reranker_name: str):
        self.index = index
        self.reranker_name = reranker_name
        self._scores: OrderedDict[tuple[str, str], float] = OrderedDict()
        self._lock = threading.Lock()

    def save_scores(self, path) -> int:
        with self._lock:
            rows = [[q, c, p] for (q, c), p in self._scores.items()]
        Path(path).write_text(json.dumps({"reranker": self.reranker_name, "scores": rows}), encoding="utf-8")
        return len(rows)

    def load_scores(self, path) -> int:
        p = Path(path)
        if not p.exists():
            return 0
        data = json.loads(p.read_text(encoding="utf-8"))
        if data.get("reranker") != self.reranker_name:
            return 0
        with self._lock:
            for q, c, s in data["scores"]:
                if c in self.index.chunks:
                    self._scores[(q, c)] = s
        return len(data["scores"])

    def _rerank(self, query: str, ids: list[str]) -> list[float]:
        """Cross-encoder scores, remembered per (query, chunk) so a repeated question skips the model."""
        with self._lock:
            known = {c: self._scores[(query, c)] for c in ids if (query, c) in self._scores}
        todo = [c for c in ids if c not in known]
        if todo:
            fresh = rerank_scores(_cross_encoder(self.reranker_name), [(query, self.index.chunks[c].text) for c in todo])
            known.update(zip(todo, fresh))
            with self._lock:
                for c, p in zip(todo, fresh):
                    self._scores[(query, c)] = p
                while len(self._scores) > self.CACHE_SIZE:
                    self._scores.popitem(last=False)
        return [known[c] for c in ids]

    def warmup(self) -> float:
        """Load both models and run one dummy dense query + rerank; returns elapsed ms."""
        t = time.perf_counter()
        embed_query("warmup")
        _cross_encoder(self.reranker_name).predict([("warmup", "warmup")], show_progress_bar=False)
        return (time.perf_counter() - t) * 1000

    def _bm25(self, query: str, collections: set[str], n: int) -> list[str]:
        scores = np.asarray(self.index.bm25.get_scores(tokenize(query)), dtype=float)
        # Role filter before ranking: disallowed chunks can never enter the top-n.
        mask = np.array([self.index.chunks[i].collection in collections for i in self.index.bm25_ids])
        scores[~mask] = -np.inf
        order = np.argsort(-scores, kind="stable")[:n]
        return [self.index.bm25_ids[i] for i in order if np.isfinite(scores[i]) and scores[i] > 0]

    def _dense(self, query: str, collections: set[str], n: int) -> list[str]:
        res = self.index.chroma.query(
            query_embeddings=[embed_query(query)],
            n_results=n,
            where={"collection": {"$in": sorted(collections)}},
        )
        return list(res["ids"][0])

    def search(self, query: str, mode: Mode, collections: set[str], k: int = 5) -> tuple[list[Hit], dict]:
        """Return (top-k hits, trace).

        Candidates: top 20 per retriever, filtered by `collections` before ranking.
        dense/bm25 return their own top-k (rrf=0.0); hybrid is the RRF (k=60) top-k;
        hybrid_rerank re-ranks the fused top 20 with the cross-encoder. The re-rank score is
        the cross-encoder logit passed through one sigmoid (0-1, see rerank_scores) so a refusal threshold tau is interpretable.
        """
        ms: dict[str, float] = {}
        t = time.perf_counter()
        bm25_ids = self._bm25(query, collections, CANDIDATES) if mode != "dense" else []
        ms["bm25"] = (time.perf_counter() - t) * 1000
        t = time.perf_counter()
        dense_ids = self._dense(query, collections, CANDIDATES) if mode != "bm25" else []
        ms["dense"] = (time.perf_counter() - t) * 1000

        bm25_rank = {c: i for i, c in enumerate(bm25_ids, 1)}
        dense_rank = {c: i for i, c in enumerate(dense_ids, 1)}

        def hit(cid: str, score: float = 0.0, rr: float | None = None) -> Hit:
            return Hit(self.index.chunks[cid], dense_rank.get(cid), bm25_rank.get(cid), score, rr)

        t = time.perf_counter()
        fused = rrf([r for r in (dense_ids, bm25_ids) if r]) if mode in ("hybrid", "hybrid_rerank") else []
        ms["fuse"] = (time.perf_counter() - t) * 1000
        ms["rerank"] = 0.0

        if mode == "dense":
            hits = [hit(c) for c in dense_ids[:k]]
        elif mode == "bm25":
            hits = [hit(c) for c in bm25_ids[:k]]
        elif mode == "hybrid":
            hits = [hit(c, s) for c, s in fused[:k]]
        else:
            pool = fused[:CANDIDATES]
            t = time.perf_counter()
            if pool:
                probs = self._rerank(query, [c for c, _ in pool])
                scored = sorted(zip(pool, probs), key=lambda x: -x[1])
                hits = [hit(c, s, p) for (c, s), p in scored[:k]]
            else:
                hits = []
            ms["rerank"] = (time.perf_counter() - t) * 1000

        trace = {
            "bm25": len(bm25_ids),
            "dense": len(dense_ids),
            "fused": len(fused),
            "ms": {k_: round(v, 1) for k_, v in ms.items()},
        }
        return hits, trace
