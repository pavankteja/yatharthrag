import { describe, expect, it } from "vitest";
import type { AskResponse } from "@/types";
import { askReducer, displayedAnswer, initialAskState } from "./askState";

const final: AskResponse = {
  request_id: "r1", masked_question: "q", pii_found: [], blocked: false, block_reason: null, intent: "answer",
  refused: false, refusal_reason: null,
  answer: "Report within 14 days [fraud_risk_management ¶49 p.19].",
  citations: [{ chunk_id: "fraud_risk_management-0015", doc_id: "fraud_risk_management", title: "FRM", page: 19, para: "49" }],
  retrieved: [], trace: [{ stage: "pii", status: "done", ms: 0.2, detail: {} }], model: "m", latency_ms: 1200,
};

describe("askReducer", () => {
  it("replaces the provisional streamed text with done.answer", () => {
    let s = askReducer(initialAskState, { type: "start", question: "q" });
    s = askReducer(s, { type: "token", text: "Report within 14 days " });
    s = askReducer(s, { type: "token", text: "[S1] and also something the validator removes" });
    expect(displayedAnswer(s)).toEqual({ text: "Report within 14 days [S1] and also something the validator removes", provisional: true });
    s = askReducer(s, { type: "done", r: final });
    expect(s.streamed).toBe("");
    expect(displayedAnswer(s)).toEqual({ text: final.answer, provisional: false });
  });

  it("shows the refusal text, not the streamed tokens, when validation refuses", () => {
    let s = askReducer(initialAskState, { type: "start", question: "q" });
    s = askReducer(s, { type: "token", text: "Bitcoin can be pledged" });
    s = askReducer(s, { type: "done", r: { ...final, refused: true, refusal_reason: "no_valid_citation", answer: "Not found in the indexed sources.", citations: [] } });
    expect(displayedAnswer(s).text).toBe("Not found in the indexed sources.");
  });

  it("marks stages that never ran as not_run when done arrives", () => {
    let s = askReducer(initialAskState, { type: "start", question: "q" });
    s = askReducer(s, { type: "stage", e: { stage: "injection", status: "blocked", ms: 0.1, detail: { rule: "ignore_instructions" } } });
    s = askReducer(s, { type: "done", r: { ...final, blocked: true, trace: [] } });
    expect(s.stages.find((x) => x.stage === "injection")?.status).toBe("blocked");
    expect(s.stages.find((x) => x.stage === "generate")?.status).toBe("not_run");
  });
});
