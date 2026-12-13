import { describe, expect, it } from "vitest";
import type { EvalReport } from "@/types";
import { evalHeadlines, proofPoints, retrievalLift } from "./headline";

// A synthetic report: the numbers only exercise the arithmetic, they are not real eval results.
const report = {
  run_at: "2026-01-01T00:00:00", git_commit: "abc1234", set: "golden", tau: 0.01, n: 20, mode: "hybrid_rerank",
  model: "m", judge_model: "j", chunk_ablation: {}, per_persona: {}, per_question: [],
  ablation: { dense: { "hit@5": 0.6, "mrr@10": 0.5, n: 10 }, hybrid_rerank: { "hit@5": 0.9, "mrr@10": 0.7, n: 10 } },
  metrics: {
    n: 20, n_answerable: 10, n_unanswerable: 6, n_injection: 4, "hit@5": 0.9, n_refused_unanswerable: 5,
    n_injection_blocked: 4, faithfulness_supported: 18, faithfulness_claims: 20, correct: 6, n_answered_answerable: 8,
    latency_ms_p50: 1000, latency_ms_p95: 2500,
  },
} as unknown as EvalReport;

describe("headline figures", () => {
  it("reads every proof point as a ratio with its denominator", () => {
    expect(proofPoints(report).map((h) => h.ratio)).toEqual([
      { num: 9, den: 10 }, { num: 18, den: 20 }, { num: 5, den: 6 }, { num: 4, den: 4 },
    ]);
  });

  it("adds correctness and median latency on the Evaluation view", () => {
    const h = evalHeadlines(report);
    expect(h.find((x) => x.key === "correct")?.ratio).toEqual({ num: 6, den: 8 });
    expect(h.find((x) => x.key === "latency")).toMatchObject({ figure: "1.00 s", note: "p95 2.50 s" });
  });

  it("reads the retrieval lift as hit@5 counts, vector alone to hybrid + re-rank", () => {
    expect(retrievalLift(report)).toEqual({ from: { num: 6, den: 10 }, to: { num: 9, den: 10 } });
  });

  it("has no lift when an ablation arm is missing", () => {
    const partial = { ...report, ablation: { hybrid_rerank: { "hit@5": 0.9, n: 10 } } } as unknown as EvalReport;
    expect(retrievalLift(partial)).toBeNull();
  });
});
