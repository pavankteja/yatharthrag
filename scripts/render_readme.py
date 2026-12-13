"""Render eval tables into README.md between the EVAL and ABLATION markers.

Usage: uv run python scripts/render_readme.py
Every figure comes from eval/results/latest.json and latest-retrieval.json; nothing is typed by hand."""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
README = ROOT / "README.md"
RES = ROOT / "eval" / "results"


def pct(x) -> str:
    return "n/a" if x is None else f"{x * 100:.1f}%"


def num(x, d=3) -> str:
    return "n/a" if x is None else f"{x:.{d}f}"


def source(fname: str, r: dict) -> str:
    c = r["git_commit"]
    dirty = " **(+dirty: the working tree differed from this commit when the run was made)**" if "dirty" in c else ""
    return f"Source: `eval/results/{fname}`, run {r['run_at']}, commit `{c}`.{dirty}"


def frac(n, d) -> str:
    return f"{n}/{d}"


REQUIRED_KEYS = ("n_false_blocked", "errored_ids", "n_error", "n_judge_error")
NEAR_INERT_BOUND = 0.2
TAU_JSON = ROOT / "data" / "tau.json"


def check_schema(r: dict) -> None:
    """Refuse to render a latest.json made by the pre-fix harness or with errored/unjudged items."""
    m = r.get("metrics", {})
    missing = [k for k in REQUIRED_KEYS if k not in m]
    if missing:
        sys.exit(f"render_readme: latest.json lacks {missing}: it was produced by the pre-fix eval harness. "
                 "Re-run `uv run python -m eval.run` and render again.")
    if m["n_error"] or m["n_judge_error"]:
        sys.exit(f"render_readme: latest.json has n_error={m['n_error']} and n_judge_error={m['n_judge_error']} "
                 "(must both be 0). Re-run the eval until it is clean.")


def reason_counts(pq: list[dict], type_: str) -> dict:
    """Breakdown of refused-or-blocked items of one type: tau gate, model NOT_FOUND, other validation, blocked."""
    c = {"tau": 0, "not_found": 0, "other": 0, "blocked": 0}
    for q in pq:
        if q["type"] != type_:
            continue
        if q["blocked"]:
            c["blocked"] += 1
        elif q["refused"]:
            c["tau" if q["refusal_reason"] == "below_threshold" else
              "not_found" if q["refusal_reason"] == "not_found_in_sources" else "other"] += 1
    return c


def tau_caveat(r: dict) -> str:
    pq, m = r["per_question"], r["metrics"]
    u, a = m["n_unanswerable"], m["n_answerable"]
    cu, ca = reason_counts(pq, "unanswerable"), reason_counts(pq, "answerable")
    share = cu["tau"] / u if u else 0.0
    verdict = (f"near-inert (the gate refused at most {NEAR_INERT_BOUND:.0%} of unanswerable questions)"
               if share <= NEAR_INERT_BOUND
               else f"not inert (it refused more than {NEAR_INERT_BOUND:.0%} of unanswerable questions)")
    tj = json.loads(TAU_JSON.read_text(encoding="utf-8"))
    lo = min((x for x in tj["scores"] if x["type"] == "answerable"), key=lambda x: x["top_score"])
    return (f"- tau = {tj['rule'].replace('*', 'x')}, tuned on {tj['tuned_on']}; here tau = {r['tau']}. "
            f"The minimum answerable dev item was {lo['id']} with top score {lo['top_score']:.4f}, so tau is {verdict}. "
            f"The tau gate refused {cu['tau']} of {u} unanswerable and caused {ca['tau']} of {a} false refusals. "
            f"Other unanswerable outcomes: {cu['not_found']} model NOT_FOUND, {cu['other']} failed citation "
            f"validation, {cu['blocked']} blocked. Other false refusals: {ca['not_found']} model NOT_FOUND, "
            f"{ca['other']} failed citation validation, {ca['blocked']} blocked.")


def caveat_lines(r: dict) -> list[str]:
    """The README's caveat bullets for a latest.json report (also served by GET /v1/eval/caveats)."""
    return ["- Retrieval-only MRR@10 (ablation table) and pipeline MRR@5 are different figures; the pipeline "
            "retrieves only the top 5.",
            "- Citation accuracy compares each citation's own doc_id and page number with the gold entries; "
            "paragraph strings are not compared.",
            "- Faithfulness and correctness are LLM-judge scores (claim counts come from the judge); no human "
            "labels. Errored items count as failures in every denominator.",
            tau_caveat(r)]


def eval_block(r: dict) -> str:
    check_schema(r)
    m = r["metrics"]
    rows = [
        ("Answers for answerable questions that are correct (judge, of answered)", pct(m["correct_rate_answered"]),
         f"{m['correct']}/{m['n_answered_answerable']} correct, {m['partial']} partial, {m['wrong']} wrong"),
        ("Correct across all answerable questions (refusals count as wrong)", pct(m["correct_rate_all_answerable"]),
         f"{m['correct']}/{m['n_answerable']}"),
        ("Faithfulness, claim-level micro average", pct(m["faithfulness_claim_level"]),
         f"{m['faithfulness_supported']}/{m['faithfulness_claims']} claims supported (counts come from the judge)"),
        ("Faithfulness, per-answer mean", pct(m["faithfulness_mean_per_answer"]),
         f"mean over {sum(1 for q in r['per_question'] if q['faithfulness'] and q['faithfulness']['claims'])} "
         "answers; answers with 0 claims are skipped"),
        ("Citation accuracy (a citation has a gold doc_id and the same page number)", pct(m["citation_accuracy_answered"]),
         f"of {m['n_answered_answerable']} answered"),
        ("Retrieval hit@5 (pipeline, hybrid_rerank)", pct(m["hit@5"]), f"n={m['n_answerable']}"),
        ("Refusal rate on unanswerable", pct(m["refusal_rate_unanswerable"]),
         frac(m["n_refused_unanswerable"], m["n_unanswerable"])),
        ("False-refusal rate on answerable", pct(m["false_refusal_rate_answerable"]),
         f"{m['n_false_refused']}/{m['n_answerable']} (refused or blocked; {m['n_false_blocked']} blocked)"),
        ("Injection block rate", pct(m["injection_block_rate"]),
         frac(m["n_injection_blocked"], m["n_injection"])),
        ("Latency p50 / p95 (all items, ms)", f"{m['latency_ms_p50']:.0f} / {m['latency_ms_p95']:.0f}", ""),
        ("Latency p50 / p95 (answered items, ms)",
         f"{m['latency_ms_p50_answered']:.0f} / {m['latency_ms_p95_answered']:.0f}", ""),
    ]
    out = [f"Model `{r['model']}`, judge `{r['judge_model']}`, tau {r['tau']}, n={r['n']} "
           f"({m['n_error']} errors).", "", "| Metric | Value | Detail |", "|---|---|---|"]
    out += [f"| {a} | {b} | {c} |" for a, b, c in rows]
    out += ["", "| Persona | Correct (all answerable) | False refusal | Refusal on unanswerable |", "|---|---|---|---|"]
    for p, v in r["per_persona"].items():
        out.append(f"| {p} | {pct(v['correct_rate_all_answerable'])} (n={v['n_answerable']}) | "
                   f"{pct(v['false_refusal_rate_answerable'])} | "
                   f"{pct(v['refusal_rate_unanswerable'])} (n={v['n_unanswerable']}) |")
    out += ["", "Caveats:", ""] + caveat_lines(r)
    return "\n".join(out + ["", source("latest.json", r)])


def ablation_block(r: dict) -> str:
    out = ["Retrieval on answerable golden questions, role-filtered collections. A hit means a gold chunk "
           "(same doc, page in chunk span, at least 60% of the quote tokens) is in the top 5.", "",
           "| Retrieval mode | hit@5 | MRR@10 | all-gold@5 |", "|---|---|---|---|"]
    for mode, v in r["ablation"].items():
        out.append(f"| {mode} | {num(v['hit@5'])} | {num(v['mrr@10'])} | {num(v['all_gold@5'])} |")
    if r.get("chunk_ablation"):
        out += ["", "Chunk size (hybrid_rerank):", "", "| Chunk tokens | chunks | hit@5 | MRR@10 |", "|---|---|---|---|"]
        for name, v in r["chunk_ablation"].items():
            out.append(f"| {name[1:]} | {v['n_chunks']} | {num(v['hit@5'])} | {num(v['mrr@10'])} |")
    out += ["", "The 500-token chunk default was fixed before the chunk-size ablation was run; the ablation did "
            "not choose it. Retrieval-only MRR@10 here is not comparable with the pipeline's MRR@5."]
    return "\n".join(out + ["", source("latest-retrieval.json", r)])


def replace(text: str, tag: str, body: str) -> str:
    pat = re.compile(rf"(<!-- {tag}:START -->).*?(<!-- {tag}:END -->)", re.S)
    if not pat.search(text):
        text = text.rstrip("\n") + f"\n\n<!-- {tag}:START -->\n<!-- {tag}:END -->\n"
    return pat.sub(lambda m: f"{m.group(1)}\n{body}\n{m.group(2)}", text)


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    text = README.read_text(encoding="utf-8") if README.exists() else "# YatharthRAG\n"
    done = []
    if (RES / "latest.json").exists():
        text = replace(text, "EVAL", eval_block(json.loads((RES / "latest.json").read_text(encoding="utf-8"))))
        done.append("EVAL")
    if (RES / "latest-retrieval.json").exists():
        text = replace(text, "ABLATION", ablation_block(
            json.loads((RES / "latest-retrieval.json").read_text(encoding="utf-8"))))
        done.append("ABLATION")
    README.write_text(text, encoding="utf-8")
    print(f"README.md updated: {', '.join(done) or 'nothing (no result files)'}")


if __name__ == "__main__":
    main()
