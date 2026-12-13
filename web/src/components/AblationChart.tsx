import { Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, XAxis, YAxis } from "recharts";
import { useWidth } from "@/lib/useWidth";
import { CHART, MODE_LABEL, TICK, VALUE_LABEL } from "@/lib/chart";
import type { RetrievalScores } from "@/types";
import { LegendItem, Panel } from "./Panel";
import { wrapTick } from "./WrapTick";

const ORDER = ["dense", "bm25", "hybrid", "hybrid_rerank"];
const label = (v: unknown) => (typeof v === "number" ? v.toFixed(2) : "");

export function AblationChart({ ablation, className }: { ablation: Record<string, RetrievalScores>; className?: string }) {
  const [ref, width] = useWidth<HTMLDivElement>(600);
  const narrow = width < 480;
  const data = ORDER.filter((k) => ablation[k]).map((k) => ({
    mode: MODE_LABEL[k] ?? k, hl: k === "hybrid_rerank", hit: ablation[k]["hit@5"], mrr: ablation[k]["mrr@10"], ms: ablation[k].ms_per_query,
  }));
  const n = ablation.hybrid_rerank?.n ?? Object.values(ablation)[0]?.n;
  return (
    <Panel className={className} title="Retrieval ablation" question={`hit@5 and MRR@10 for each retriever, over ${n} questions`}
      info="Does each retrieval component earn its place? hit@5: the gold passage is in the top 5. MRR@10: mean reciprocal rank of the gold passage in the top 10. Blue is the configuration in production.">
      <div className="mb-1 flex flex-wrap gap-x-5 gap-y-1"><LegendItem color={CHART.accent} label="hit@5" /><LegendItem color={CHART.accentLight} label="MRR@10" /><span className="text-sm text-ink-3">blue = in production</span></div>
      <div ref={ref} className="h-72">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 24, right: 4, bottom: 4, left: 0 }} barCategoryGap={narrow ? 10 : 36} barGap={narrow ? 2 : 4}>
            <CartesianGrid vertical={false} stroke={CHART.grid} />
            <XAxis dataKey="mode" tickLine={false} axisLine={{ stroke: CHART.axis }} interval={0} tickMargin={8}
              {...(narrow ? { tick: wrapTick(9), height: 48 } : { tick: { ...TICK, fontSize: 14 } })} />
            <YAxis domain={[0, 1]} ticks={[0, 1, 2, 3, 4].map((i) => i / 4)} tickLine={false} axisLine={false} width={narrow ? 36 : 44} tick={TICK} />
            <Bar dataKey="hit" fill={CHART.series1} isAnimationActive={false} radius={[2, 2, 0, 0]}>
              <LabelList dataKey="hit" position="top" formatter={label} style={narrow ? { ...VALUE_LABEL, fontSize: 13 } : VALUE_LABEL} />
              {data.map((d) => <Cell key={d.mode} fill={d.hl ? CHART.accent : CHART.muted1} />)}
            </Bar>
            <Bar dataKey="mrr" fill={CHART.series2} isAnimationActive={false} radius={[2, 2, 0, 0]}>
              <LabelList dataKey="mrr" position="top" formatter={label} style={{ ...VALUE_LABEL, fill: CHART.text, fontSize: narrow ? 13 : 14 }} />
              {data.map((d) => <Cell key={d.mode} fill={d.hl ? CHART.accentLight : CHART.muted2} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className={`mt-1 grid grid-cols-4 text-center text-sm text-ink-3 tnum ${narrow ? "pl-9" : "pl-11"}`}>
        {data.map((d) => <span key={d.mode}>{d.ms != null ? `${Math.round(d.ms)} ms${narrow ? "" : " per query"}` : ""}</span>)}
      </div>
      {narrow && <p className="mt-1 text-sm text-ink-3">ms per query, under each bar</p>}
    </Panel>
  );
}
