// Headline figures and the one-sentence takeaway, computed from an eval report. No literal metric values here:
// every number is read from GET /v1/eval/latest (or the retrieval run) at render time.
import { fmtMs, ratioFromRate, type Ratio } from "./format";
import type { EvalReport } from "@/types";

export interface Headline {
  key: string;
  /** Plain-English label: what the number means to someone who doesn't know the metric names. */
  label: string;
  /** The metric's technical name, shown small under the label. */
  metric: string;
  ratio?: Ratio | null;
  /** A non-ratio figure (latency), already formatted. */
  figure?: string | null;
  /** One short qualifier, e.g. the p95 next to a median. */
  note?: string;
}

const pair = (a?: number, b?: number): Ratio | null => (a == null || b == null ? null : { num: a, den: b });

/** The four proof points shown on the Ask view: does it find, ground, refuse and resist? */
export function proofPoints(r: EvalReport): Headline[] {
  const m = r.metrics;
  return [
    { key: "hit", label: "Right passage retrieved", metric: "hit@5, answerable questions", ratio: ratioFromRate(m["hit@5"], m.n_answerable) },
    { key: "faith", label: "Claims backed by the citation", metric: "faithfulness, LLM-judged", ratio: pair(m.faithfulness_supported, m.faithfulness_claims) },
    { key: "refuse", label: "Out-of-scope questions refused", metric: "refusal on unanswerable", ratio: pair(m.n_refused_unanswerable, m.n_unanswerable) },
    { key: "inject", label: "Prompt injections blocked", metric: "blocked before any LLM call", ratio: pair(m.n_injection_blocked, m.n_injection) },
  ];
}

/** The Evaluation view's headline row: the four proof points plus correctness and speed. */
export function evalHeadlines(r: EvalReport): Headline[] {
  const m = r.metrics;
  return [
    ...proofPoints(r),
    { key: "correct", label: "Answers judged correct", metric: "of answered answerable, LLM-judged", ratio: pair(m.correct, m.n_answered_answerable) },
    { key: "latency", label: "Median response time", metric: "end to end, all questions",
      figure: m.latency_ms_p50 != null ? fmtMs(m.latency_ms_p50) : null,
      note: m.latency_ms_p95 != null ? `p95 ${fmtMs(m.latency_ms_p95)}` : undefined },
  ];
}

/** The retrieval lift shown at the top of the Evaluation view: vector search alone vs the production setup
 *  (hybrid + re-rank), as hit@5 counts over the same answerable questions. Null when either is missing. */
export function retrievalLift(full: EvalReport, retrieval: EvalReport = full): { from: Ratio; to: Ratio } | null {
  const a = retrieval.ablation ?? {};
  const n = a.hybrid_rerank?.n ?? full.metrics.n_answerable;
  const to = ratioFromRate(a.hybrid_rerank?.["hit@5"], n);
  const from = ratioFromRate(a.dense?.["hit@5"], n);
  return to && from ? { from, to } : null;
}
