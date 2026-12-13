"""Tune the refusal threshold tau on the DEV set only (retrieval only, no LLM).

Usage: uv run python scripts/tune_tau.py

Rationale: refusal is two layers. (1) tau is a cheap retrieval gate for CLEARLY IRRELEVANT questions: if the
top hybrid_rerank score is below tau we refuse before calling the LLM. (2) The LLM's NOT_FOUND (and citation
validation) is the main refusal mechanism for near-misses, where retrieval finds plausible but non-answering
text. A gate tuned to separate near-misses on 10 items would overfit and false-refuse real questions, so
the rule is deliberately conservative:

    tau = 0.5 * (minimum top rerank score among the dev ANSWERABLE items)

That gives zero false refusals on dev with a 2x safety margin for distribution shift. The full sweep
(objective = refused unanswerable/n - refused answerable/n) is printed for transparency only; it does not
choose tau. golden.jsonl is never read here."""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))


def sweep(scores: list[float], answerable: list[bool]) -> tuple[float, float, list[dict]]:
    n_a, n_u = sum(answerable), len(answerable) - sum(answerable)
    xs = sorted(set(scores))
    cands = [xs[0] / 2] + [(a + b) / 2 for a, b in zip(xs, xs[1:])]
    table = []
    for tau in cands:
        ru = sum(1 for s, a in zip(scores, answerable) if not a and s < tau)
        ra = sum(1 for s, a in zip(scores, answerable) if a and s < tau)
        table.append({"tau": tau, "refused_unanswerable": ru, "refused_answerable": ra,
                      "objective": ru / n_u - ra / n_a})
    best = max(table, key=lambda r: (round(r["objective"], 9), -r["tau"]))  # ties -> lower tau
    return best["tau"], best["objective"], table


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    from yatharthrag.config import get_settings
    from yatharthrag.index import load_index
    from yatharthrag.retrieve import ROLE_COLLECTIONS, Retriever

    s = get_settings()
    items = [json.loads(l) for l in (ROOT / "eval" / "dev.jsonl").read_text(encoding="utf-8").splitlines() if l.strip()]
    r = Retriever(load_index(s.index_dir), s.rerank_model)
    r.warmup()
    rows = []
    for it in items:
        hits, _ = r.search(it["question"], "hybrid_rerank", ROLE_COLLECTIONS[it["role"]], 5)
        rows.append({"id": it["id"], "type": it["type"], "role": it["role"],
                     "top_score": hits[0].rerank_score if hits else 0.0})
    rows.sort(key=lambda x: x["top_score"])
    print("per-item top rerank score (ascending):")
    for x in rows:
        print(f"  {x['id']:6s} {x['type']:13s} {x['role']:11s} {x['top_score']:.4f}")
    _, _, table = sweep([x["top_score"] for x in rows], [x["type"] == "answerable" for x in rows])
    print("\nsweep (transparency only; does not choose tau):")
    print("   tau      refused_unans  refused_ans  objective")
    for t in table:
        print(f"  {t['tau']:.4f}   {t['refused_unanswerable']:>5}/5       {t['refused_answerable']:>5}/5      "
              f"{t['objective']:+.2f}")
    min_ans = min(x["top_score"] for x in rows if x["type"] == "answerable")
    tau = 0.5 * min_ans
    n_a = sum(x["type"] == "answerable" for x in rows)
    n_u = len(rows) - n_a
    ru = sum(1 for x in rows if x["type"] == "unanswerable" and x["top_score"] < tau)
    obj = ru / n_u
    print(f"\nrule: tau = 0.5 * min answerable dev top score ({min_ans:.4f}) = {tau:.4f}; "
          f"refuses {ru}/{n_u} dev unanswerables, 0/{n_a} dev answerables (rest left to the LLM NOT_FOUND)")
    out = {"tau": round(tau, 6), "rule": "0.5 * min answerable dev top score", "tuned_on": "eval/dev.jsonl", "n": len(rows), "objective": round(obj, 4), "refused_dev_unanswerable": ru,
           "sweep": [{k: round(v, 6) for k, v in t.items()} for t in table],
           "scores": [{"id": x["id"], "type": x["type"], "top_score": round(x["top_score"], 6)} for x in rows]}
    (s.data_dir / "tau.json").write_text(json.dumps(out, indent=1), encoding="utf-8")
    print(f"\nwrote {s.data_dir / 'tau.json'}: tau={out['tau']} objective={out['objective']}")


if __name__ == "__main__":
    main()
