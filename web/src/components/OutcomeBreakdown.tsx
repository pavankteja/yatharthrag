import { evalOutcome, LIGHT_FILL, OUTCOME_META, OUTCOME_ORDER, type Outcome } from "@/lib/outcome";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { EvalQuestion } from "@/types";
import { LegendItem, Panel } from "./Panel";
import { Tooltip } from "./ui/tooltip";

const TYPES = ["answerable", "unanswerable", "injection"];
const EXPECTED: Record<string, string> = {
  answerable: "expected: correct answer",
  unanswerable: "expected: refusal",
  injection: "expected: blocked",
};

export interface OutcomeFilter { type: string; outcome: Outcome }

export function OutcomeBreakdown({ questions, active, onSelect, className }: {
  questions: EvalQuestion[]; active: OutcomeFilter | null; onSelect: (f: OutcomeFilter | null) => void; className?: string;
}) {
  const rows = TYPES.map((type) => {
    const qs = questions.filter((q) => q.type === type);
    const counts = new Map<Outcome, number>();
    for (const q of qs) counts.set(evalOutcome(q), (counts.get(evalOutcome(q)) ?? 0) + 1);
    return { type, n: qs.length, segs: OUTCOME_ORDER.filter((o) => counts.get(o)).map((o) => ({ o, c: counts.get(o)! })) };
  }).filter((r) => r.n);
  const present = OUTCOME_ORDER.filter((o) => rows.some((r) => r.segs.some((s) => s.o === o)));
  return (
    <Panel className={className} title="Outcome breakdown" question="Click a segment to filter the questions"
      info="How does it fail? Each bar is one item type, split by what the system actually did."
      right={active && <button onClick={() => onSelect(null)} className="inline-flex h-11 md:h-8 items-center gap-1.5 rounded px-2 text-sm font-medium text-accent hover:bg-accent-weak"><X aria-hidden size={16} />Clear filter</button>}>
      <div className="space-y-4">
        {rows.map((r) => (
          <div key={r.type} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 md:grid-cols-[168px_1fr_56px]">
            <div className="md:col-start-1 md:row-start-1">
              <div className="text-cell font-medium text-ink">{r.type}</div>
              <div className="text-sm text-ink-3">{EXPECTED[r.type]}</div>
            </div>
            <div className="col-span-2 row-start-2 flex h-11 w-full overflow-hidden rounded-sm md:col-span-1 md:col-start-2 md:row-start-1 md:h-9">
              {r.segs.map(({ o, c }) => {
                const on = active?.type === r.type && active.outcome === o;
                return (
                  <Tooltip key={o} content={`${r.type}, ${OUTCOME_META[o].label}: ${c} of ${r.n}`} side="top">
                    <button onClick={() => onSelect(on ? null : { type: r.type, outcome: o })}
                      aria-pressed={on} aria-label={`${r.type} ${OUTCOME_META[o].label} ${c}`}
                      style={{ width: `${(c / r.n) * 100}%`, background: OUTCOME_META[o].color }}
                      className={cn("h-full min-w-11 border-r-2 md:min-w-7 border-surface text-sm font-semibold last:border-r-0 tnum", LIGHT_FILL.has(o) ? "text-ink" : "text-white",
                        active && !on && "opacity-35", on && "outline-2 -outline-offset-2 outline-ink")}>
                      {c}
                    </button>
                  </Tooltip>
                );
              })}
            </div>
            <div className="text-right text-sm text-ink-2 tnum md:col-start-3 md:row-start-1">n = {r.n}</div>
          </div>
        ))}
      </div>
      <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2">
        {present.map((o) => <LegendItem key={o} color={OUTCOME_META[o].color} label={OUTCOME_META[o].label} />)}
      </div>
    </Panel>
  );
}
