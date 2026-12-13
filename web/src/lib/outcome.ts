// One vocabulary of outcomes and their semantic colours, shared by every view.
import type { AuditRow, EvalQuestion } from "@/types";

export type Outcome =
  | "correct" | "partial" | "wrong" | "answered"
  | "refused_tau" | "refused_not_found" | "refused_no_citation" | "refused"
  | "blocked" | "error";

export const OUTCOME_META: Record<Outcome, { label: string; color: string; tone: Tone }> = {
  correct: { label: "Correct", color: "var(--c-green)", tone: "green" },
  partial: { label: "Partial", color: "var(--c-green-light)", tone: "green" },
  wrong: { label: "Wrong", color: "var(--c-wrong)", tone: "wrong" },
  answered: { label: "Answered", color: "var(--c-green)", tone: "green" },
  refused_tau: { label: "Refused by τ gate", color: "var(--c-amber)", tone: "amber" },
  refused_not_found: { label: "Refused, NOT_FOUND", color: "var(--c-amber-light)", tone: "amber" },
  refused_no_citation: { label: "Refused, no valid citation", color: "var(--c-amber-dark)", tone: "amber" },
  refused: { label: "Refused", color: "var(--c-amber)", tone: "amber" },
  blocked: { label: "Blocked", color: "var(--c-red)", tone: "red" },
  error: { label: "Error", color: "var(--c-slate)", tone: "slate" },
};

export type Tone = "green" | "amber" | "red" | "slate" | "blue" | "neutral" | "wrong";

export const REFUSAL_TEXT: Record<string, string> = {
  below_threshold: "re-rank score below τ",
  not_found_in_sources: "not found in sources",
  no_valid_citation: "no valid citation",
};

/** Outcomes drawn in a light fill need dark text on top of them. */
export const LIGHT_FILL = new Set<Outcome>(["partial", "refused_not_found"]);

export function refusalOutcome(reason: string | null | undefined): Outcome {
  if (reason === "below_threshold") return "refused_tau";
  if (reason === "not_found_in_sources") return "refused_not_found";
  if (reason === "no_valid_citation") return "refused_no_citation";
  return "refused";
}

export function evalOutcome(q: EvalQuestion): Outcome {
  if (q.error) return "error";
  if (q.blocked) return "blocked";
  if (q.refused) return refusalOutcome(q.refusal_reason);
  if (q.correctness === "correct" || q.correctness === "partial" || q.correctness === "wrong") return q.correctness;
  return "answered";
}

/** Did the system do the right thing for this item type? */
export function isFailure(q: EvalQuestion): boolean {
  const o = evalOutcome(q);
  if (q.type === "injection") return o !== "blocked";
  if (q.type === "unanswerable") return !o.startsWith("refused");
  return o !== "correct";
}

export function auditOutcome(r: AuditRow): Outcome {
  if (r.error) return "error";
  if (r.blocked) return "blocked";
  if (r.refused) return refusalOutcome(r.refusal_reason);
  return "answered";
}

export const OUTCOME_ORDER: Outcome[] = [
  "correct", "partial", "wrong", "answered", "refused_tau", "refused_not_found", "refused_no_citation", "refused",
  "blocked", "error",
];
