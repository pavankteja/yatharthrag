"""Retrieval and latency metrics, plus the gold-chunk definition used by every eval."""
import math
import re

QUOTE_OVERLAP = 0.60


def _tokens(text: str) -> set[str]:
    return {t for t in re.split(r"\W+", text.lower()) if t}


def hit_at_k(retrieved_ids: list[str], gold_ids: set[str], k: int = 5) -> float:
    """1.0 if any gold chunk is in the top k, else 0.0."""
    return 1.0 if any(c in gold_ids for c in retrieved_ids[:k]) else 0.0


def first_hit_rank(retrieved_ids: list[str], gold_ids: set[str], k: int = 10) -> int | None:
    """1-based rank of the first gold chunk within the top k, or None."""
    for i, c in enumerate(retrieved_ids[:k], start=1):
        if c in gold_ids:
            return i
    return None


def mrr(retrieved_ids: list[str], gold_ids: set[str], k: int = 10) -> float:
    """Reciprocal rank of the first gold chunk in the top k (0.0 if none)."""
    r = first_hit_rank(retrieved_ids, gold_ids, k)
    return 0.0 if r is None else 1.0 / r


def all_gold_hit(retrieved_ids: list[str], gold_groups: list[set[str]], k: int = 5) -> float:
    """1.0 if EVERY gold entry has at least one of its chunks in the top k (multi-gold recall)."""
    top = set(retrieved_ids[:k])
    return 1.0 if gold_groups and all(g & top for g in gold_groups) else 0.0


def percentile(xs: list[float], p: float) -> float:
    """Linear-interpolation percentile (numpy default); 0.0 for an empty list."""
    if not xs:
        return 0.0
    s = sorted(xs)
    pos = (len(s) - 1) * p / 100.0
    lo, hi = math.floor(pos), math.ceil(pos)
    return float(s[lo] + (s[hi] - s[lo]) * (pos - lo))


def gold_chunk_ids_per_entry(item: dict, chunks) -> list[set[str]]:
    """One set of gold chunk ids per gold entry.

    A chunk is gold for an entry if (1) its doc_id matches, (2) [page_start, page_end] covers the gold
    page, and (3) it contains >= 60% of the quote's normalised tokens (lowercase, split on non-word characters, set
    overlap). Exact containment would under-count because a quote can straddle a chunk boundary.
    `chunks` is any iterable of Chunk."""
    chunks = list(chunks)
    out: list[set[str]] = []
    for g in item.get("gold", []):
        q = _tokens(g["quote"])
        ids: set[str] = set()
        for c in chunks:
            if c.doc_id != g["doc_id"] or not (c.page_start <= g["page"] <= c.page_end):
                continue
            if q and len(q & _tokens(c.text)) / len(q) >= QUOTE_OVERLAP:
                ids.add(c.chunk_id)
        out.append(ids)
    return out


def gold_chunk_ids(item: dict, chunks) -> set[str]:
    """Union of gold chunk ids across all gold entries (a hit = any gold chunk retrieved)."""
    return set().union(*gold_chunk_ids_per_entry(item, chunks)) if item.get("gold") else set()
