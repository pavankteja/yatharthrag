// Plain-English names for the pipeline stages, shared by the Ask intro's flow diagram and the live stage stepper,
// so the diagram a reader sees first and the trace after a question read as the same thing.
export const STAGE_LABEL: Record<string, string> = {
  pii: "Mask PII",
  injection: "Safety check",
  route: "Route",
  retrieve: "Search",
  rerank: "Re-rank",
  generate: "Answer",
  validate: "Verify cites",
  audit: "Audit log",
};

export const stageLabel = (stage: string) => STAGE_LABEL[stage] ?? stage;
