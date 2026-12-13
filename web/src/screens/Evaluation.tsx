import { useState } from "react";
import { getEvalLatest, getEvalRetrieval } from "@/api";
import { AblationChart } from "@/components/AblationChart";
import { Caveats } from "@/components/Caveats";
import { ChunkAblationChart } from "@/components/ChunkAblationChart";
import { LatencyHistogram } from "@/components/LatencyHistogram";
import { OutcomeBreakdown, type OutcomeFilter } from "@/components/OutcomeBreakdown";
import { PersonaTable } from "@/components/PersonaTable";
import { QuestionTable } from "@/components/QuestionTable";
import { QualitySummary } from "@/components/QualitySummary";
import { EmptyState, ErrorState, SkeletonRows } from "@/components/StateViews";
import { FigureRow } from "@/components/FigureRow";
import { ArrowRight, Scale } from "lucide-react";
import { InfoTip } from "@/components/InfoTip";
import { evalHeadlines, retrievalLift } from "@/lib/headline";
import type { Ratio } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import type { Role } from "@/types";

export function Evaluation({ session, role }: { session: number; role: Role }) {
  const full = useAsync(getEvalLatest, [session]);
  const retr = useAsync(getEvalRetrieval, [session]);
  const [filter, setFilter] = useState<OutcomeFilter | null>(null);

  if (full.error?.status === 403) {
    return <div className="p-4 md:p-6"><EmptyState>The evaluation report is visible to staff and compliance roles. You are signed in as {role}.</EmptyState></div>;
  }
  if (full.error?.status === 404) {
    return <div className="p-4 md:p-6"><EmptyState>No eval run yet: run <code className="font-mono">python -m eval.run</code>.</EmptyState></div>;
  }
  if (full.error) return <div className="p-4 md:p-6"><ErrorState what="Evaluation report (GET /v1/eval/latest)" message={full.error.message} onRetry={full.reload} /></div>;
  if (full.loading || !full.data) return <div className="p-4 md:p-6"><div className="rounded-md border border-line bg-surface py-2"><SkeletonRows rows={10} cols={6} /></div></div>;

  const r = full.data;
  // Retrieval charts prefer the dedicated (possibly newer) retrieval-only run, else the full run's ablation.
  const rr = retr.data && Object.keys(retr.data.ablation ?? {}).length ? retr.data : r;
  const lift = retrievalLift(r, rr);
  const m = r.metrics;
  return (
    <div className="relative min-h-0 flex-1 overflow-auto">
      <div className="mx-auto max-w-[1600px] space-y-4 px-4 pb-10 pt-4 md:px-6 md:pt-6">
        <h1 className="sr-only">Evaluation</h1>
        <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Chip strong>{r.n} questions</Chip>
              <Chip>{m.n_answerable} answerable</Chip>
              <Chip>{m.n_unanswerable} out of scope</Chip>
              <Chip>{m.n_injection} injections</Chip>
              {r.judge_model && (
                <span className="inline-flex min-h-10 flex-wrap items-center gap-1.5 rounded-md border border-line-strong bg-surface py-1 pl-3 pr-1.5 text-ink-2">
                  <Scale aria-hidden size={15} />LLM judge <code className="font-mono text-ink">{r.judge_model}</code>
                  <InfoTip label="About the judge">
                    Faithfulness and correctness are graded by this LLM, a different model family from the answering model ({r.model ?? "–"}). No human labels. See Caveats.
                  </InfoTip>
                </span>
              )}
            </div>
          </div>
          {lift && <Lift from={lift.from} to={lift.to} />}
        </header>
        <FigureRow items={evalHeadlines(r)} />
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          <AblationChart ablation={rr.ablation} className="xl:col-span-7" />
          <ChunkAblationChart chunkAblation={rr.chunk_ablation} fixed={rr.chunk_tokens} className="xl:col-span-5" />
          <OutcomeBreakdown questions={r.per_question} active={filter} onSelect={setFilter} className="xl:col-span-7" />
          <PersonaTable questions={r.per_question} className="xl:col-span-5" />
        </div>
        <QualitySummary report={r} />
        <QuestionTable questions={r.per_question} tau={r.tau} outcomeFilter={filter} onOutcomeFilter={setFilter} />
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          <LatencyHistogram questions={r.per_question} p50={r.metrics.latency_ms_p50} p95={r.metrics.latency_ms_p95} className="xl:col-span-7" />
          <Caveats session={session} className="xl:col-span-5" />
        </div>
      </div>
    </div>
  );
}

function Chip({ children, strong }: { children: React.ReactNode; strong?: boolean }) {
  return <span className={`inline-flex h-10 items-center rounded-md border px-3 tnum ${strong ? "border-ink-3 font-semibold text-ink" : "border-line-strong bg-surface text-ink-2"}`}>{children}</span>;
}

/** Before → after: how many answerable questions get the right passage in the top 5. */
function Lift({ from, to }: { from: Ratio; to: Ratio }) {
  return (
    <div className="inline-flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-line bg-surface px-3 py-1 tnum">
      <span className="inline-flex items-center gap-0.5 text-base font-medium text-ink">
        Right passage in top 5
        <InfoTip label="About this comparison">hit@5 on the answerable questions: vector search alone vs. the production retriever (BM25 + vector fused with RRF, then a cross-encoder re-ranker).</InfoTip>
      </span>
      <span className="hidden h-5 w-px bg-line sm:block" aria-hidden />
      <span className="text-ink-2"><span className="text-sm">Vector</span> <span className="ml-1 text-lg font-semibold">{from.num}/{from.den}</span></span>
      <ArrowRight aria-hidden size={20} className="text-accent" />
      <span className="text-accent"><span className="text-sm font-medium">Hybrid + re-rank</span> <span className="ml-1 text-lg font-semibold">{to.num}/{to.den}</span></span>
      {to.num > from.num && <span className="rounded bg-ok/10 px-2 py-0.5 text-sm font-semibold text-ok">+{to.num - from.num}</span>}
    </div>
  );
}
