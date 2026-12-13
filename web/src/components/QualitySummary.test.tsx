import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { EvalReport } from "@/types";
import { QualitySummary, qualityGroups } from "./QualitySummary";
import { TooltipProvider } from "./ui/tooltip";

// A synthetic report: the numbers only exercise the arithmetic, they are not real eval results.
const report = {
  run_at: "2026-01-01T00:00:00", git_commit: "abc1234", set: "golden", tau: 0.01, n: 20, mode: "hybrid_rerank",
  model: "m", judge_model: "j", ablation: {}, chunk_ablation: {}, per_persona: {},
  per_question: [{ id: "q1", type: "answerable", persona: "customer", hit_rank: 1, latency_ms: 4000 }],
  metrics: {
    n: 20, n_answerable: 10, n_unanswerable: 6, n_injection: 4, "hit@5": 0.9, "mrr@5_pipeline": 0.75,
    n_refused_unanswerable: 5, n_injection_blocked: 4, n_false_refused: 2, n_answered_answerable: 8,
    citation_accuracy_answered: 0.875, answered_without_citation: 0, faithfulness_supported: 18, faithfulness_claims: 20,
    faithfulness_mean_per_answer: 0.92, n_judged: 8, correct: 6, partial: 1, wrong: 1,
    latency_ms_p50: 1000, latency_ms_p95: 2000, latency_ms_p50_answered: 1100, latency_ms_p95_answered: 1900,
  },
} as unknown as EvalReport;

describe("QualitySummary", () => {
  it("groups measures by the question each answers", () => {
    expect(qualityGroups(report).map((g) => g.question)).toEqual([
      "Finds the right text?", "Refuses safely?", "Grounded and correct?", "Fast enough?",
    ]);
  });

  it("shows every ratio with its denominator and the definition behind an info tip", () => {
    render(<TooltipProvider><QualitySummary report={report} /></TooltipProvider>);
    const row = (name: string) => screen.getByText(name).closest("tr") as HTMLElement;
    expect(within(row("Retrieval hit@5")).getByText("9/10")).toBeTruthy();
    expect(within(row("Refusal on unanswerable")).getByText("5/6")).toBeTruthy();
    expect(within(row("Correct, of all answerable")).getByText("6/10")).toBeTruthy();
    expect(within(row("Faithfulness, claim level")).getByRole("button", { name: "Definition of Faithfulness, claim level" })).toBeTruthy();
    expect(within(row("Latency, all questions")).getByText("1.00 s")).toBeTruthy();
  });

  it("scales latency bars to the slowest question", () => {
    const fast = qualityGroups(report)[3].rows[0];
    expect(fast.latency?.max).toBe(4000);
  });
});
