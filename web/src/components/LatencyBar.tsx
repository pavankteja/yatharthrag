import { fmtMs } from "@/lib/format";
import { Tooltip } from "./ui/tooltip";

// Shades of slate for stages: the bar answers "where did the time go?", so no stage needs a hue.
const SHADES = ["#1f2f47", "#3b4d68", "#5a6c87", "#7d8ea7", "#a2b0c3", "#c4cedb", "#2c3e59", "#4f617c"];

export function LatencyBar({ stages, total }: { stages: { stage: string; ms: number | null }[]; total: number | null }) {
  const parts = stages.filter((s) => (s.ms ?? 0) > 0) as { stage: string; ms: number }[];
  const sum = parts.reduce((a, s) => a + s.ms, 0);
  const denom = Math.max(sum, total ?? 0);
  if (!denom) return <p className="text-sm text-ink-3">The time budget appears once stages report timings.</p>;
  const other = total != null && total > sum ? total - sum : 0;
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between text-sm text-ink-2">
        <span>Latency by stage</span>
        <span className="text-ink-2"><span className="font-mono font-medium text-ink tnum">{fmtMs(total ?? sum)}</span> total</span>
      </div>
      <div className="flex h-4 w-full overflow-hidden rounded-sm bg-subtle" role="img"
        aria-label={parts.map((p) => `${p.stage} ${fmtMs(p.ms)}`).join(", ")}>
        {parts.map((p, i) => (
          <Tooltip key={p.stage} content={`${p.stage}: ${fmtMs(p.ms)}`} side="top">
            <div style={{ width: `${(p.ms / denom) * 100}%`, background: SHADES[i % SHADES.length] }}
              className="h-full min-w-px border-r border-surface last:border-r-0" />
          </Tooltip>
        ))}
        {other > 0 && <div style={{ width: `${(other / denom) * 100}%` }} className="h-full bg-line" title={`overhead ${fmtMs(other)}`} />}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-2 tnum">
        {parts.map((p, i) => (
          <span key={p.stage} className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm" style={{ background: SHADES[i % SHADES.length] }} />
            {p.stage} <span className="font-mono">{fmtMs(p.ms)}</span>
          </span>
        ))}
        {other > 0 && <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-line" />overhead <span className="font-mono">{fmtMs(other)}</span></span>}
      </div>
    </div>
  );
}
