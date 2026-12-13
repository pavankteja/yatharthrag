import { Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, XAxis, YAxis } from "recharts";
import { useWidth } from "@/lib/useWidth";
import { CHART, TICK, VALUE_LABEL } from "@/lib/chart";
import type { RetrievalScores } from "@/types";
import { LegendItem, Panel } from "./Panel";
import { wrapTick } from "./WrapTick";

const label = (v: unknown) => (typeof v === "number" ? v.toFixed(2) : "");

export function ChunkAblationChart({ chunkAblation, fixed, className }: { chunkAblation: Record<string, RetrievalScores>; fixed?: number; className?: string }) {
  const [ref, width] = useWidth<HTMLDivElement>(600);
  const narrow = width < 480;
  const data = Object.entries(chunkAblation)
    .map(([k, v]) => ({ size: Number(k.replace(/\D/g, "")), hit: v["hit@5"], mrr: v["mrr@10"], chunks: v.n_chunks }))
    .sort((a, b) => a.size - b.size)
    .map((d) => ({ ...d, hl: d.size === fixed, name: `${d.size} tokens` }));
  return (
    <Panel className={className} title="Chunk size" question="Hybrid + re-rank, by chunk size"
      info={`${fixed ?? "The production size"} tokens was fixed before this ablation was run, so the chart is a check, not a tuning result.`}>
      <div className="mb-1 flex flex-wrap gap-x-5 gap-y-1"><LegendItem color={CHART.accent} label="hit@5" /><LegendItem color={CHART.accentLight} label="MRR@10" /><span className="text-sm text-ink-3">blue = in production</span></div>
      <div ref={ref} className="h-72">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 24, right: 4, bottom: 4, left: 0 }} barCategoryGap={narrow ? 10 : 36} barGap={narrow ? 2 : 4}>
            <CartesianGrid vertical={false} stroke={CHART.grid} />
            <XAxis dataKey="name" tickLine={false} axisLine={{ stroke: CHART.axis }} interval={0} tickMargin={8}
              {...(narrow ? { tick: wrapTick(9), height: 48 } : { tick: { ...TICK, fontSize: 14 } })} />
            <YAxis domain={[0, 1]} ticks={[0, 1, 2, 3, 4].map((i) => i / 4)} tickLine={false} axisLine={false} width={narrow ? 36 : 44} tick={TICK} />
            <Bar dataKey="hit" fill={CHART.series1} isAnimationActive={false} radius={[2, 2, 0, 0]}>
              <LabelList dataKey="hit" position="top" formatter={label} style={narrow ? { ...VALUE_LABEL, fontSize: 13 } : VALUE_LABEL} />
              {data.map((d) => <Cell key={d.size} fill={d.hl ? CHART.accent : CHART.muted1} />)}
            </Bar>
            <Bar dataKey="mrr" fill={CHART.series2} isAnimationActive={false} radius={[2, 2, 0, 0]}>
              <LabelList dataKey="mrr" position="top" formatter={label} style={{ ...VALUE_LABEL, fill: CHART.text, fontSize: narrow ? 13 : 14 }} />
              {data.map((d) => <Cell key={d.size} fill={d.hl ? CHART.accentLight : CHART.muted2} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className={`mt-1 grid text-center text-sm text-ink-3 tnum ${narrow ? "pl-9" : "pl-11"}`} style={{ gridTemplateColumns: `repeat(${data.length || 1}, 1fr)` }}>
        {data.map((d) => <span key={d.size}>{d.chunks != null ? `${d.chunks} chunks` : ""}</span>)}
      </div>
    </Panel>
  );
}
