import { CHART } from "@/lib/chart";
import { percentile } from "@/lib/format";
import { placeMarkerLabels } from "@/lib/markers";
import { useSize } from "@/lib/useWidth";
import type { EvalQuestion } from "@/types";
import { LegendItem, Panel } from "./Panel";

const MIN_H = 288, PAD = { l: 44, r: 16, t: 52, b: 44 };
const ROW = 18; // marker label row height

/** A "nice" bin width in seconds so that the histogram has about `target` bins. */
function niceStep(max: number, target = 12): number {
  const raw = max / target;
  const mag = 10 ** Math.floor(Math.log10(raw || 1));
  return [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
}

export function LatencyHistogram({ questions, p50, p95, className }: { questions: EvalQuestion[]; p50?: number; p95?: number; className?: string }) {
  const [ref, size] = useSize<HTMLDivElement>({ w: 720, h: MIN_H });
  const W = size.w, H = Math.max(MIN_H, size.h);
  const pts = questions.filter((q) => q.latency_ms != null).map((q) => ({
    s: (q.latency_ms as number) / 1000, answered: !q.refused && !q.blocked && !q.error,
  }));
  if (!pts.length) return <Panel className={className} title="Latency distribution"><p className="text-base text-ink-3">No latency data in this run.</p></Panel>;
  const max = Math.max(...pts.map((p) => p.s));
  const q50 = p50 != null ? p50 / 1000 : percentile(pts.map((p) => p.s), 50);
  const q95 = p95 != null ? p95 / 1000 : percentile(pts.map((p) => p.s), 95);
  // A few slow outliers would squeeze every other question into one bar. When the slowest question is far past
  // p95, the axis ends a little past p95 and the outliers are counted in one overflow bar at the right.
  const clip = q95 != null && max > q95 * 2.5 ? q95 * 1.6 : max;
  const step = niceStep(clip);
  const nb = Math.max(1, Math.ceil(clip / step + 1e-9));
  const xEnd = nb * step;
  const bins = Array.from({ length: nb }, (_, i) => ({ x0: i * step, a: 0, o: 0 }));
  const over = { a: 0, o: 0 };
  for (const p of pts) {
    const b = p.s >= xEnd && clip < max ? over : bins[Math.min(nb - 1, Math.floor(p.s / step))];
    if (p.answered) b.a++; else b.o++;
  }
  const hasOver = over.a + over.o > 0;
  const yMax = Math.max(1, ...bins.map((b) => b.a + b.o), over.a + over.o);
  const slots = nb + (hasOver ? 1.6 : 0); // the overflow bar sits after a gap of 0.6 bins
  const x = (s: number) => PAD.l + (s / step / slots) * (W - PAD.l - PAD.r);
  const y = (c: number) => H - PAD.b - (c / yMax) * (H - PAD.t - PAD.b);
  const bw = Math.max(1, x(step) - x(0) - 2);
  const ox = x(xEnd + step * 0.6);
  const yTicks = Array.from(new Set([0, Math.round(yMax / 2), yMax]));
  const xTicks = bins.filter((_, i) => i % Math.ceil(nb / (W < 480 ? 3 : 8)) === 0).map((b) => b.x0).concat(hasOver && W < 480 ? [] : [xEnd]);
  const maxS = max.toFixed(1);
  const markers = placeMarkerLabels(
    [q50 != null ? { x: x(q50), text: `p50 ${q50.toFixed(2)} s` } : null, q95 != null ? { x: x(q95), text: `p95 ${q95.toFixed(2)} s` } : null]
      .filter((m): m is { x: number; text: string } => m != null),
    PAD.l, W - PAD.r, 8.2);
  return (
    <Panel className={className} fill title="Latency distribution" question={`${pts.length} questions. Dashed lines mark p50 and p95.`}
      info={`End-to-end time per question, answered (green) vs refused or blocked (grey).${hasOver ? ` The right-hand bar counts the ${over.a + over.o} slowest questions (up to ${maxS} s), so the rest are not squeezed together.` : ""}`}
>
      <div className="mb-1 flex flex-wrap gap-x-5 gap-y-1"><LegendItem color={CHART.green} label="answered" /><LegendItem color={CHART.series2} label="refused / blocked" /></div>
      {/* The chart fills whatever height the row gives it (the Caveats panel beside it sets that). */}
      <div ref={ref} className="relative min-h-[288px] w-full flex-1">
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="absolute left-0 top-0 block" role="img"
          aria-label={`Latency histogram; p50 ${q50?.toFixed(2)} s, p95 ${q95?.toFixed(2)} s`}>
          {yTicks.map((t) => (
            <g key={t}>
              <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke={CHART.grid} />
              <text x={PAD.l - 8} y={y(t) + 4.5} fontSize={13} textAnchor="end" fill={CHART.text}>{t}</text>
            </g>
          ))}
          {bins.map((b) => (
            <g key={b.x0}>
              {b.o > 0 && <rect x={x(b.x0) + 1} y={y(b.o)} width={bw} height={y(0) - y(b.o)} fill={CHART.series2} />}
              {b.a > 0 && <rect x={x(b.x0) + 1} y={y(b.o + b.a)} width={bw} height={y(b.o) - y(b.o + b.a)} fill={CHART.green} />}
            </g>
          ))}
          {hasOver && (
            <g>
              {over.o > 0 && <rect x={ox + 1} y={y(over.o)} width={bw} height={y(0) - y(over.o)} fill={CHART.series2} />}
              {over.a > 0 && <rect x={ox + 1} y={y(over.o + over.a)} width={bw} height={y(over.o) - y(over.o + over.a)} fill={CHART.green} />}
              <text x={ox + 1 + bw / 2} y={y(over.a + over.o) - 6} fontSize={14} fontWeight={500} textAnchor="middle" fill={CHART.ink}>{over.a + over.o}</text>
              <text x={ox + 1 + bw / 2} y={H - PAD.b + 18} fontSize={13} textAnchor="middle" fill={CHART.text}>{`> ${Number(xEnd.toFixed(2))}`}</text>
            </g>
          )}
          <line x1={PAD.l} x2={W - PAD.r} y1={y(0)} y2={y(0)} stroke={CHART.axis} />
          {xTicks.map((t) => (
            <text key={t} x={x(t)} y={H - PAD.b + 18} fontSize={13} textAnchor="middle" fill={CHART.text}>{Number(t.toFixed(2))}</text>
          ))}
          <text x={(W + PAD.l) / 2} y={H - 4} fontSize={13} textAnchor="middle" fill={CHART.text}>latency (s)</text>
          <text x={PAD.l - 8} y={PAD.t - 8} fontSize={13} textAnchor="end" fill={CHART.text}>n</text>
          {markers.map((m) => {
            const ty = 14 + m.row * ROW;
            return (
              <g key={m.text}>
                <line x1={m.x} x2={m.x} y1={ty - 12} y2={H - PAD.b} stroke={CHART.accent} strokeWidth={1.5} strokeDasharray="4 3" />
                <text x={m.tx} y={ty} fontSize={14} fontWeight={500} textAnchor={m.anchor} fill={CHART.accent}>{m.text}</text>
              </g>
            );
          })}
        </svg>
      </div>
    </Panel>
  );
}
