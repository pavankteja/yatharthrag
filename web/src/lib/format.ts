// Number formatting. Every metric is shown with its denominator, never as a bare percentage.

export interface Ratio {
  num: number;
  den: number;
}

/** A rate reported by the eval (0..1) over `den` items, converted back to a count. */
export function ratioFromRate(rate: number | null | undefined, den: number | null | undefined): Ratio | null {
  if (rate == null || den == null || !Number.isFinite(rate) || den <= 0) return null;
  return { num: Math.round(rate * den), den };
}

export function pct(num: number, den: number, digits = 1): string {
  if (den <= 0) return "n/a";
  return `${((num / den) * 100).toFixed(digits)}%`;
}

/** "num/den (pct)", the canonical way to show a metric. */
export function formatMetric(r: Ratio | null, digits = 1): string {
  if (!r) return "n/a";
  return `${r.num}/${r.den} (${pct(r.num, r.den, digits)})`;
}

export function fmtScore(x: number | null | undefined, digits = 3): string {
  if (x == null || !Number.isFinite(x)) return "–";
  return x.toFixed(digits);
}

export function fmtMs(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms)) return "–";
  if (ms >= 10000) return `${(ms / 1000).toFixed(1)} s`;
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)} s`;
  return `${ms < 10 ? ms.toFixed(1) : Math.round(ms)} ms`;
}

export function fmtTime(ts: number | string): string {
  const d = typeof ts === "number" ? new Date(ts * 1000) : new Date(ts);
  if (Number.isNaN(d.getTime())) return String(ts);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** Nearest-rank percentile of a list (p in 0..100). */
export function percentile(values: number[], p: number): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * s.length);
  return s[Math.min(s.length - 1, Math.max(0, rank - 1))];
}

export const shortHash = (h: string, n = 12) => (h ? `${h.slice(0, n)}…` : "–");

/** "fraud_risk_management-0015" -> "fraud_risk_management". */
export const docOfChunk = (chunkId: string) => chunkId.replace(/-\d+$/, "");
