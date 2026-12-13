// Chart constants. SVG presentation attributes cannot read CSS variables, so the palette is repeated here.
export const CHART = {
  series1: "#33455e", // primary series (dark slate)
  series2: "#8c9aae", // secondary series (mid slate)
  axis: "#8592a5",
  grid: "#e3e8ee",
  text: "#445064",
  ink: "#142033",
  accent: "#1d5fc4",
  accentLight: "#93b4e6", // the highlighted configuration's secondary series
  muted1: "#9eabbd",      // non-highlighted primary series
  muted2: "#d0d7e1",      // non-highlighted secondary series
  green: "#1d7a3e",
  amber: "#c27c0e",
  red: "#b42318",
  slate: "#64748b",
};

/** Chart type sizes: axis ticks sit at the 13 px floor, value labels at 14 px. */
export const TICK = { fontSize: 13, fill: "#445064" };
export const VALUE_LABEL = { fontSize: 14, fill: "#142033", fontWeight: 500 };

export const PERSONA_LABEL: Record<string, string> = {
  branch_staff: "Branch staff",
  compliance_officer: "Compliance officer",
  customer: "Customer",
};

export const MODE_LABEL: Record<string, string> = {
  dense: "Dense",
  bm25: "BM25",
  hybrid: "Hybrid (RRF)",
  hybrid_rerank: "Hybrid + rerank",
};
