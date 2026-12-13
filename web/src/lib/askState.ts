// State machine for one /v1/ask/stream request. Streamed tokens are provisional: `done` replaces them.
import type { AskResponse, SourceRef, StageEvent, StageStatus, StreamError } from "@/types";

export const STAGES = ["pii", "injection", "route", "retrieve", "rerank", "generate", "validate", "audit"] as const;

export interface StageState {
  stage: string;
  status: StageStatus;
  ms: number | null;
  detail: Record<string, unknown>;
}

export interface AskState {
  phase: "idle" | "streaming" | "done" | "error";
  question: string;
  stages: StageState[];
  sources: Record<string, SourceRef>;
  /** Provisional streamed text; empty once `done` arrives. */
  streamed: string;
  final: AskResponse | null;
  error: StreamError | null;
}

export type AskAction =
  | { type: "start"; question: string }
  | { type: "stage"; e: StageEvent }
  | { type: "sources"; sources: Record<string, SourceRef> }
  | { type: "token"; text: string }
  | { type: "done"; r: AskResponse }
  | { type: "error"; e: StreamError }
  | { type: "reset" }
  /** Show a past chat again, exactly as it ended. */
  | { type: "restore"; state: AskState };

const pending = (): StageState[] => STAGES.map((stage) => ({ stage, status: "pending", ms: null, detail: {} }));

export const initialAskState: AskState = {
  phase: "idle", question: "", stages: pending(), sources: {}, streamed: "", final: null, error: null,
};

function upsert(stages: StageState[], s: StageState): StageState[] {
  const i = stages.findIndex((x) => x.stage === s.stage);
  if (i === -1) return [...stages, s];
  const next = stages.slice();
  next[i] = s;
  return next;
}

export function askReducer(state: AskState, a: AskAction): AskState {
  switch (a.type) {
    case "reset":
      return initialAskState;
    case "restore":
      return a.state;
    case "start":
      return { ...initialAskState, stages: pending(), phase: "streaming", question: a.question };
    case "stage":
      return { ...state, stages: upsert(state.stages, { ...a.e, ms: a.e.ms ?? null, detail: a.e.detail ?? {} }) };
    case "sources":
      return { ...state, sources: a.sources };
    case "token":
      return { ...state, streamed: state.streamed + a.text };
    case "done": {
      // The trace in `done` is authoritative too; stages that never ran are marked not_run.
      let stages = state.stages;
      for (const t of a.r.trace) stages = upsert(stages, { ...t, ms: t.ms ?? null, detail: t.detail ?? {} });
      stages = stages.map((s) => (s.status === "pending" || s.status === "running" ? { ...s, status: "not_run" } : s));
      return { ...state, phase: "done", stages, final: a.r, streamed: "" };
    }
    case "error": {
      const stages = state.stages.map((s) =>
        s.status === "running" ? { ...s, status: "error" as const } : s.status === "pending" ? { ...s, status: "not_run" as const } : s);
      return { ...state, phase: "error", stages, error: a.e };
    }
  }
}

/** What the answer pane shows: the authoritative answer once done, else the provisional stream. */
export function displayedAnswer(s: AskState): { text: string; provisional: boolean } {
  if (s.final) return { text: s.final.answer, provisional: false };
  return { text: s.streamed, provisional: true };
}
