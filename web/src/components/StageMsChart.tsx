import { fmtMs } from "@/lib/format";

/** Horizontal mini bar chart of per-stage milliseconds (used by the audit record and the audit side sheet). */
export function StageMsChart({ stageMs }: { stageMs: Record<string, number> }) {
  const rows = Object.entries(stageMs);
  const max = Math.max(1, ...rows.map(([, v]) => v));
  if (!rows.length) return <p className="text-sm text-ink-3">No stage timings recorded.</p>;
  return (
    <div className="space-y-2">
      {rows.map(([stage, ms]) => (
        <div key={stage} className="grid grid-cols-[96px_1fr_80px] items-center gap-3 text-sm tnum">
          <span className="text-ink-2">{stage}</span>
          <div className="h-3 rounded-sm bg-subtle"><div className="h-full rounded-sm bg-data" style={{ width: `${(ms / max) * 100}%` }} /></div>
          <span className="text-right font-mono text-ink">{fmtMs(ms)}</span>
        </div>
      ))}
    </div>
  );
}
