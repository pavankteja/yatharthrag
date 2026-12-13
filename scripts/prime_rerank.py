"""Pre-score the eval and dev questions with the cross-encoder so the hosted demo answers them without re-ranking.

uv run python scripts/prime_rerank.py   (CPU, writes data/rerank_cache.json)
"""
import json
import sys
from pathlib import Path

from yatharthrag.config import get_settings
from yatharthrag.index import load_index
from yatharthrag.retrieve import ROLE_COLLECTIONS, Retriever
from yatharthrag.safety import check_injection, mask_pii

ROOT = Path(__file__).resolve().parent.parent
EXTRA = ["What is the timeline for reporting fraud to RBI?", "Can a customer pledge Bitcoin for an overdraft?"]


def main() -> None:
    s = get_settings()
    r = Retriever(load_index(s.index_dir), s.rerank_model)
    qs = list(EXTRA)
    for f in ("eval/golden.jsonl", "eval/dev.jsonl"):
        qs += [json.loads(line)["question"] for line in (ROOT / f).read_text(encoding="utf-8").splitlines() if line.strip()]
    sets = {frozenset(c) for c in ROLE_COLLECTIONS.values()}
    for i, q in enumerate(qs, 1):
        text = mask_pii(q[: s.max_question_chars * 4]).text[: s.max_question_chars]
        if check_injection(text).blocked:
            continue
        for c in sets:
            r.search(text, "hybrid_rerank", set(c))
        print(f"{i}/{len(qs)}", file=sys.stderr)
    print(r.save_scores(s.data_dir / "rerank_cache.json"), "scores")


if __name__ == "__main__":
    main()
