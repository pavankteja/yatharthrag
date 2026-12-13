"""Query the index from the command line."""
import argparse
import sys
import time

from yatharthrag.config import get_settings
from yatharthrag.index import load_index
from yatharthrag.retrieve import ROLE_COLLECTIONS, Retriever


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    p = argparse.ArgumentParser()
    p.add_argument("question")
    p.add_argument("--mode", default="hybrid_rerank", choices=["dense", "bm25", "hybrid", "hybrid_rerank"])
    p.add_argument("--role", default="staff", choices=sorted(ROLE_COLLECTIONS))
    p.add_argument("-k", type=int, default=5)
    a = p.parse_args()

    s = get_settings()
    t = time.perf_counter()
    retriever = Retriever(load_index(s.index_dir), s.rerank_model)
    retriever.warmup()
    load_ms = (time.perf_counter() - t) * 1000
    hits, trace = retriever.search(a.question, a.mode, ROLE_COLLECTIONS[a.role], a.k)
    mode_fused = a.mode.startswith("hybrid")
    for i, h in enumerate(hits, 1):
        if h.rerank_score is not None:
            score = f"{h.rerank_score:.4f}"
        elif mode_fused:
            score = f"{h.rrf:.4f}"
        else:
            score = "n/a"
        pages = f"pp.{h.chunk.page_start}-{h.chunk.page_end}"
        preview = " ".join(h.chunk.text.split())[:200]
        ranks = f"dense#{h.dense_rank} bm25#{h.bm25_rank}"
        print(f"{i}. score={score} ({ranks}) {h.chunk.label} {pages}\n   {preview}")
    print(f"trace: {trace} load_ms={load_ms:.0f}")


if __name__ == "__main__":
    main()
