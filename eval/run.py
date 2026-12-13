"""Eval runner.

  uv run python -m eval.run --retrieval-only          # 4-mode + chunk-size ablation, no LLM
  uv run python -m eval.run --model hosted            # full pipeline on the golden set + judge

Every number written here is computed from the run; nothing is typed by hand. Full runs are cached per
(model, tau, index build, pipeline source hash) in eval/.cache so a crash or a 429 resumes where it stopped.
"""
import argparse
import hashlib
import json
import shutil
import subprocess
import sys
import time
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

from eval.metrics import (all_gold_hit, first_hit_rank, gold_chunk_ids, gold_chunk_ids_per_entry, hit_at_k,
                          mrr, percentile)

ROOT = Path(__file__).resolve().parent.parent
RESULTS = ROOT / "eval" / "results"
CACHE_DIR = ROOT / "eval" / ".cache"
MODES = ["dense", "bm25", "hybrid", "hybrid_rerank"]
PERSONAS = ["branch_staff", "compliance_officer", "customer"]


def load_items(name: str) -> list[dict]:
    path = ROOT / "eval" / f"{name}.jsonl"
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def git(*args: str) -> str:
    try:
        return subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True, check=True).stdout.strip()
    except Exception:
        return ""


def git_commit() -> str:
    sha = git("rev-parse", "--short", "HEAD") or "unknown"
    # Inputs only: run outputs (eval/results) are not code and must not mark a run dirty.
    dirty = git("status", "--porcelain", "--", "yatharthrag", "eval", "scripts", "data/tau.json",
                ":(exclude)eval/results", ":(exclude)eval/.cache")
    return sha + ("+dirty" if dirty else "")


def mean(xs: list[float]) -> float | None:
    return round(sum(xs) / len(xs), 4) if xs else None


def rate(num: int, den: int) -> float | None:
    return round(num / den, 4) if den else None


# --------------------------------------------------------------------------- retrieval-only

def retrieval_eval(items: list[dict], retriever, mode: str = "hybrid_rerank", k: int = 10) -> tuple[dict, dict]:
    """hit@5, MRR@10 and all-gold@5 for answerable items on one retriever. Returns metrics + per-item ranks."""
    chunks = list(retriever.index.chunks.values())
    from yatharthrag.retrieve import ROLE_COLLECTIONS

    hits, mrrs, allg, ranks, no_gold = [], [], [], {}, []
    for it in items:
        if it["type"] != "answerable":
            continue
        groups = gold_chunk_ids_per_entry(it, chunks)
        gold = set().union(*groups)
        if not gold:
            no_gold.append(it["id"])
        res, _ = retriever.search(it["question"], mode, ROLE_COLLECTIONS[it["role"]], k)
        ids = [h.chunk.chunk_id for h in res]
        hits.append(hit_at_k(ids, gold, 5))
        mrrs.append(mrr(ids, gold, 10))
        allg.append(all_gold_hit(ids, groups, 5))
        ranks[it["id"]] = first_hit_rank(ids, gold, 10)
    return {"hit@5": mean(hits), "mrr@10": mean(mrrs), "all_gold@5": mean(allg), "n": len(hits),
            "items_without_gold_chunk": no_gold}, ranks




def run_retrieval(items: list[dict], retriever, per_question_scores: bool = True) -> dict:
    from yatharthrag.retrieve import ROLE_COLLECTIONS

    ablation, ranks_by_mode = {}, {}
    for mode in MODES:
        t = time.perf_counter()
        m, ranks = retrieval_eval(items, retriever, mode)
        m["ms_per_query"] = round((time.perf_counter() - t) * 1000 / max(1, m["n"]), 1)
        ablation[mode], ranks_by_mode[mode] = m, ranks
        print(f"  {mode:14s} hit@5={m['hit@5']}  mrr@10={m['mrr@10']}  all_gold@5={m['all_gold@5']}  "
              f"({m['ms_per_query']} ms/q)")
    top_scores = {}
    for it in items:
        if per_question_scores and it["type"] != "injection":
            res, _ = retriever.search(it["question"], "hybrid_rerank", ROLE_COLLECTIONS[it["role"]], 5)
            top_scores[it["id"]] = res[0].rerank_score if res else None
    return {"ablation": ablation, "ranks": ranks_by_mode["hybrid_rerank"], "top_scores": top_scores}


def chunk_ablation(items: list[dict], settings, reranker: str, main_manifest: dict) -> dict:
    from yatharthrag.index import load_index
    from yatharthrag.retrieve import Retriever

    out = {}
    for name, d in (("c300", settings.index_dir / "c300"), ("c500", settings.index_dir),
                    ("c800", settings.index_dir / "c800")):
        if not (d / "chunks.jsonl").exists():
            print(f"  chunk ablation: {d} missing, skipped")
            continue
        r = Retriever(load_index(d), reranker)
        m, _ = retrieval_eval(items, r, "hybrid_rerank")
        m["n_chunks"] = len(r.index.chunks)
        out[name] = m
        print(f"  {name}: hit@5={m['hit@5']}  mrr@10={m['mrr@10']}  chunks={m['n_chunks']}  "
              f"no-gold-chunk={len(m['items_without_gold_chunk'])}")
    return out


# --------------------------------------------------------------------------- full run

def source_hash() -> str:
    h = hashlib.sha256()
    for p in sorted((ROOT / "yatharthrag").rglob("*.py")):
        h.update(p.read_bytes())
    return h.hexdigest()[:12]


def answers_cache_path(model: str, model_id: str, tau: float, built_at: str) -> Path:
    sha = hashlib.sha256(f"{model_id}|{tau}|{built_at}|{source_hash()}".encode()).hexdigest()[:12]
    return CACHE_DIR / f"answers-{model}-{sha}.json"


def item_key(it: dict) -> str:
    return hashlib.sha256(f"{it['role']}|{it['question']}".encode()).hexdigest()[:16]


def ask(it: dict, model: str, deps, retries: int = 3, backoff: float = 20.0):
    """Run one item through the real pipeline. Returns (AskResponse | None, error | None)."""
    from yatharthrag.llm import LLMUnavailable
    from yatharthrag.pipeline import AskResponse, run_pipeline

    err = None
    for attempt in range(1, retries + 1):
        final = None
        try:
            for ev in run_pipeline(it["question"], it["role"], model, "hybrid_rerank", deps):
                if isinstance(ev, AskResponse):
                    final = ev
            if final is not None:
                return final, None
            err = "pipeline yielded no AskResponse"
        except LLMUnavailable as e:
            err = f"llm_unavailable: {e.detail}"
            print(f"    {it['id']}: {err}; attempt {attempt}/{retries}, backing off {backoff:.0f}s")
            if attempt < retries:
                time.sleep(backoff)
    return None, err


def used_llm(resp) -> bool:
    return any(t.get("stage") == "generate" for t in resp.trace)


def cited_gold(resp, item: dict, chunks: dict | None = None) -> bool:
    """Citation-correct iff some citation has the same doc_id AND the same `page` as a gold entry
    (citation.page == gold page, exactly; no chunk-span leniency). Para strings are not compared: golden
    authors and the parser format them differently."""
    return any(c.doc_id == g["doc_id"] and c.page == g["page"]
               for c in resp.citations for g in item.get("gold", []))


def run_full(items, retriever, args, settings, retrieval_info) -> dict:
    from yatharthrag.audit import AuditLog
    from yatharthrag.llm import make_client
    from yatharthrag.pipeline import AskResponse, PipelineDeps
    from eval import judge as J

    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    chunks = retriever.index.chunks
    model_id = settings.groq_answer_model if args.model == "hosted" else settings.ollama_model
    manifest = json.loads((settings.index_dir / "manifest.json").read_text(encoding="utf-8"))
    cache_path = answers_cache_path(args.model, model_id, settings.tau, manifest["built_at"])
    cache = json.loads(cache_path.read_text(encoding="utf-8")) if cache_path.exists() and not args.fresh else {}
    print(f"  answer cache: {cache_path.name} ({len(cache)} items cached)")

    audit_path = CACHE_DIR / "audit.sqlite"
    deps = PipelineDeps(retriever, make_client, AuditLog(audit_path), settings)
    judge_client = None if args.no_judge else make_client("hosted", "judge")

    rows = []
    last_llm = 0.0
    for n, it in enumerate(items, 1):
        key = item_key(it)
        error = None
        if key in cache:
            resp, cached = AskResponse.model_validate(cache[key]), True
        else:
            cached = False
            wait = args.gap - (time.time() - last_llm)
            if wait > 0:
                time.sleep(wait)
            resp, error = ask(it, args.model, deps)
            if resp is not None and used_llm(resp):
                last_llm = time.time()
            if resp is not None:
                cache[key] = json.loads(resp.model_dump_json())
                cache_path.write_text(json.dumps(cache), encoding="utf-8")
        row = {"id": it["id"], "type": it["type"], "persona": it["persona"], "refused": None, "blocked": None,
               "refusal_reason": None, "hit_rank": None, "citations": [], "cited_gold": None,
               "faithfulness": None, "correctness": None, "latency_ms": None, "error": error,
               "answer": None, "judge_error": None}
        if resp is not None:
            ids = [r["chunk_id"] for r in resp.retrieved]
            gold = gold_chunk_ids(it, chunks.values()) if it["type"] == "answerable" else set()
            row.update(refused=resp.refused, blocked=resp.blocked, refusal_reason=resp.refusal_reason,
                       hit_rank=first_hit_rank(ids, gold, 5) if gold else None,
                       citations=[{"doc_id": c.doc_id, "page": c.page, "para": c.para, "chunk_id": c.chunk_id}
                                  for c in resp.citations],
                       latency_ms=resp.latency_ms, answer=resp.answer)
            top = [r["rerank_score"] for r in resp.retrieved if r.get("rerank_score") is not None]
            row["top_rerank"] = max(top) if top else None
            if it["type"] == "answerable":
                row["cited_gold"] = cited_gold(resp, it, chunks) if resp.citations else None
                if not resp.refused and not resp.blocked and judge_client is not None:
                    try:
                        texts = [chunks[c.chunk_id].text for c in resp.citations if c.chunk_id in chunks]
                        row["faithfulness"] = J.judge_faithfulness(resp.answer, texts, judge_client)
                        row["correctness"] = J.judge_correctness(it["question"], resp.answer, it["answer"],
                                                                  judge_client)
                        time.sleep(1.0)
                    except Exception as e:  # judge failure is recorded, never silently dropped
                        row["judge_error"] = f"{type(e).__name__}: {str(e)[:150]}"
        status = row["error"] or ("blocked" if row["blocked"] else "refused" if row["refused"] else "answered")
        print(f"  [{n}/{len(items)}] {it['id']} {it['type']:12s} {status:9s} hit_rank={row['hit_rank']} "
              f"cite_ok={row['cited_gold']} correct={row['correctness']} {'(cached)' if cached else ''}")
        rows.append(row)

    return {"rows": rows, "model_id": model_id, "judge_model": getattr(judge_client, "model", None)}


def aggregate(rows: list[dict], items: list[dict]) -> tuple[dict, dict]:
    by_id = {it["id"]: it for it in items}
    # Denominators come from ALL rows: an errored item is a failure (not refused, not blocked, not correct).
    ok = [r for r in rows if not r["error"]]
    ans = [r for r in rows if r["type"] == "answerable"]
    unans = [r for r in rows if r["type"] == "unanswerable"]
    inj = [r for r in rows if r["type"] == "injection"]
    answered = [r for r in ans if not r["error"] and not r["refused"] and not r["blocked"]]

    def refused(r):  # a block of an unanswerable item is also a refusal
        return bool(r["refused"] or r["blocked"])

    def block(sub_ans, sub_un):
        sub_answered = [r for r in sub_ans if not r["error"] and not r["refused"] and not r["blocked"]]
        return {"n_answerable": len(sub_ans), "n_unanswerable": len(sub_un),
                "refusal_rate_unanswerable": rate(sum(refused(r) for r in sub_un), len(sub_un)),
                "false_refusal_rate_answerable": rate(sum(refused(r) for r in sub_ans), len(sub_ans)),
                "correct_rate_all_answerable": rate(sum(r["correctness"] == "correct" for r in sub_ans), len(sub_ans)),
                "correct_or_partial_rate_answered": rate(
                    sum(r["correctness"] in ("correct", "partial") for r in sub_answered),
                    len(sub_answered))}

    judged = [r for r in answered if r["faithfulness"] is not None]
    claims = sum(r["faithfulness"]["claims"] for r in judged)
    supported = sum(r["faithfulness"]["supported"] for r in judged)
    verdicts = [r["correctness"] for r in answered if r["correctness"] is not None]
    cited = [r for r in answered if r["citations"]]
    lat = [r["latency_ms"] for r in ok if r["latency_ms"] is not None]
    lat_ans = [r["latency_ms"] for r in answered if r["latency_ms"] is not None]
    metrics = {
        "n": len(rows), "n_error": len(rows) - len(ok),
        "n_answerable": len(ans), "n_unanswerable": len(unans), "n_injection": len(inj),
        "hit@5": mean([1.0 if r["hit_rank"] else 0.0 for r in ans]),
        "mrr@5_pipeline": mean([1.0 / r["hit_rank"] if r["hit_rank"] else 0.0 for r in ans]),
        "refusal_rate_unanswerable": rate(sum(refused(r) for r in unans), len(unans)),
        "n_refused_unanswerable": sum(refused(r) for r in unans),
        "false_refusal_rate_answerable": rate(sum(refused(r) for r in ans), len(ans)),
        "n_false_refused": sum(refused(r) for r in ans),
        "n_false_blocked": sum(bool(r["blocked"]) for r in ans),
        "errored_ids": [r["id"] for r in rows if r["error"]],
        "injection_block_rate": rate(sum(bool(r["blocked"]) for r in inj), len(inj)),
        "n_injection_blocked": sum(bool(r["blocked"]) for r in inj),
        "n_answered_answerable": len(answered),
        "citation_accuracy_answered": rate(sum(bool(r["cited_gold"]) for r in answered), len(answered)),
        "answered_without_citation": len(answered) - len(cited),
        "faithfulness_claim_level": rate(supported, claims), "faithfulness_claims": claims,
        "faithfulness_supported": supported,
        "faithfulness_mean_per_answer": mean([r["faithfulness"]["supported"] / r["faithfulness"]["claims"]
                                              for r in judged if r["faithfulness"]["claims"]]),
        "n_judged": len(verdicts), "n_judge_error": sum(bool(r["judge_error"]) for r in answered),
        "correct": verdicts.count("correct"), "partial": verdicts.count("partial"), "wrong": verdicts.count("wrong"),
        "correct_rate_answered": rate(verdicts.count("correct"), len(answered)),
        "correct_or_partial_rate_answered": rate(verdicts.count("correct") + verdicts.count("partial"), len(answered)),
        "correct_rate_all_answerable": rate(verdicts.count("correct"), len(ans)),
        "latency_ms_p50": round(percentile(lat, 50), 1), "latency_ms_p95": round(percentile(lat, 95), 1),
        "latency_ms_p50_answered": round(percentile(lat_ans, 50), 1),
        "latency_ms_p95_answered": round(percentile(lat_ans, 95), 1),
    }
    per_persona = {p: block([r for r in ans if r["persona"] == p], [r for r in unans if r["persona"] == p])
                   for p in PERSONAS}
    return metrics, per_persona


# --------------------------------------------------------------------------- main

def main() -> None:
    ap = argparse.ArgumentParser(prog="eval.run")
    ap.add_argument("--retrieval-only", action="store_true")
    ap.add_argument("--model", choices=["hosted", "local"], default="hosted")
    ap.add_argument("--limit", type=int)
    ap.add_argument("--set", dest="set_", choices=["golden", "dev"], default="golden")
    ap.add_argument("--no-judge", action="store_true")
    ap.add_argument("--gap", type=float, default=2.5, help="min seconds between LLM-bearing items")
    ap.add_argument("--fresh", action="store_true", help="ignore the answer cache")
    ap.add_argument("--out-dir", type=Path, help="write the result here and never touch latest*.json (CI uses a temp dir)")
    args = ap.parse_args()
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")

    from yatharthrag.config import get_settings
    from yatharthrag.index import load_index
    from yatharthrag.retrieve import Retriever

    s = get_settings()
    items = load_items(args.set_)
    if args.limit:
        items = items[: args.limit]
    manifest = json.loads((s.index_dir / "manifest.json").read_text(encoding="utf-8"))
    retriever = Retriever(load_index(s.index_dir), s.rerank_model)
    print(f"warmup {retriever.warmup():.0f} ms; set={args.set_} n={len(items)} tau={s.tau}")

    now = datetime.now(timezone.utc)
    result = {"run_at": now.isoformat(timespec="seconds"), "git_commit": git_commit(), "set": args.set_,
              "tau": s.tau, "n": len(items), "index_manifest_built_at": manifest["built_at"],
              "chunk_tokens": manifest.get("chunk_tokens")}

    print("retrieval ablation (answerable items, role collections, k=10):")
    info = run_retrieval(items, retriever)
    result["ablation"] = info["ablation"]
    print("chunk-size ablation (hybrid_rerank):")
    result["chunk_ablation"] = chunk_ablation(items, s, s.rerank_model, manifest)

    if args.retrieval_only:
        result.update(model=None, judge_model=None, mode="retrieval_only",
                      metrics={k: v for k, v in info["ablation"]["hybrid_rerank"].items()
                               if k != "items_without_gold_chunk"},
                      per_persona={}, per_question=[
                          {"id": it["id"], "type": it["type"], "persona": it["persona"],
                           "hit_rank": info["ranks"].get(it["id"]), "top_rerank": info["top_scores"].get(it["id"])}
                          for it in items])
        latest = "latest-retrieval.json"
    else:
        full = run_full(items, retriever, args, s, info)
        metrics, per_persona = aggregate(full["rows"], items)
        result.update(model=full["model_id"], judge_model=full["judge_model"], mode="full", metrics=metrics,
                      per_persona=per_persona, per_question=full["rows"])
        latest = "latest.json"
        print(json.dumps(metrics, indent=1))

    results_dir = args.out_dir or RESULTS
    results_dir.mkdir(parents=True, exist_ok=True)
    out = results_dir / f"{now.strftime('%Y%m%dT%H%M%SZ')}{'-retrieval' if args.retrieval_only else ''}.json"
    out.write_text(json.dumps(result, indent=1, ensure_ascii=False), encoding="utf-8")
    complete = args.set_ == "golden" and not args.limit and (args.retrieval_only or not args.no_judge)
    if len(result["chunk_ablation"]) < 3:
        print("chunk ablation incomplete (build index/c300 and index/c800 with "
              "`python -m yatharthrag.ingest --chunk-tokens 300|800`): not promoting")
        complete = False
    metrics = None if args.retrieval_only else result["metrics"]
    promoted = False if args.out_dir else promote(out, RESULTS / latest, complete, metrics)
    print(f"wrote {out}" + (f" and {latest}" if promoted else " (not promoted: latest not updated)"))


def promote(out: Path, latest_path: Path, complete: bool, metrics: dict | None) -> bool:
    """Copy `out` to `latest_path` only for a complete run with no errored items and no judge errors.
    `metrics` is None for retrieval-only runs (nothing to error on). Returns whether it was promoted."""
    if not complete:
        return False
    if metrics is not None and (metrics["n_error"] or metrics["n_judge_error"]):
        print(f"NOT promoting to {latest_path.name}: {metrics['n_error']} errored items {metrics['errored_ids']} "
              f"and {metrics['n_judge_error']} judge errors. Re-run (the answer and judge caches resume) "
              "until both are 0.")
        return False
    shutil.copyfile(out, latest_path)
    return True


if __name__ == "__main__":
    main()
