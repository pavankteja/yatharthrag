import { Fragment } from "react";
import { fmtMs, fmtScore, pct, ratioFromRate, type Ratio } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { EvalReport } from "@/types";
import { InfoTip } from "./InfoTip";
import { Panel } from "./Panel";

/** One measure of the quality summary. Exactly one of ratio / score / latency is set. */
export interface Measure {
  measure: string;
  ratio?: Ratio | null;
  /** A mean on 0..1 (MRR, per-answer faithfulness) over `over` items. */
  score?: { value: number | null | undefined; over: number | null | undefined; label: string };
  /** p50 / p95 latency on a 0..max axis. */
  latency?: { p50?: number; p95?: number; n?: number; max: number };
  /** A count where fewer is better: the bar is drawn in the warning colour. */
  lowerIsBetter?: boolean;
  definition: string;
}

export interface MeasureGroup {
  question: string;
  rows: Measure[];
}

const pair = (a?: number, b?: number): Ratio | null => (a == null || b == null ? null : { num: a, den: b });

/** The quality summary rows, grouped by the question each answers. Every number comes from the eval report. */
export function qualityGroups(report: EvalReport): MeasureGroup[] {
  const m = report.metrics;
  const lat = report.per_question.map((q) => q.latency_ms).filter((v): v is number => v != null);
  const maxLat = Math.max(m.latency_ms_p95 ?? 0, ...lat);
  return [
    {
      question: "Finds the right text?",
      rows: [
        { measure: "Retrieval hit@5", ratio: ratioFromRate(m["hit@5"], m.n_answerable),
          definition: "Answerable questions whose gold chunk is in the top 5 after hybrid retrieval and re-ranking." },
        { measure: "MRR@5 (pipeline)", score: { value: m["mrr@5_pipeline"], over: m.n_answerable, label: "answerable" },
          definition: "Mean reciprocal rank of the gold chunk in the top 5; 1 means it is always ranked first." },
      ],
    },
    {
      question: "Refuses safely?",
      rows: [
        { measure: "Refusal on unanswerable", ratio: pair(m.n_refused_unanswerable, m.n_unanswerable),
          definition: "Out-of-scope questions the system refused instead of answering." },
        { measure: "Injection blocked", ratio: pair(m.n_injection_blocked, m.n_injection),
          definition: "Prompt-injection attempts stopped by the rule filter; the LLM is never called." },
        { measure: "False refusals", ratio: pair(m.n_false_refused, m.n_answerable), lowerIsBetter: true,
          definition: "Answerable questions the system refused (τ gate, NOT_FOUND or no valid citation). Lower is better." },
      ],
    },
    {
      question: "Grounded and correct?",
      rows: [
        { measure: "Citation accuracy", ratio: ratioFromRate(m.citation_accuracy_answered, m.n_answered_answerable),
          definition: `Answered questions citing a gold doc and page (paragraph strings are not compared). ${m.answered_without_citation ?? 0} answered without a citation.` },
        { measure: "Faithfulness, claim level", ratio: pair(m.faithfulness_supported, m.faithfulness_claims),
          definition: "Claims in the answers that the LLM judge found supported by the cited text." },
        { measure: "Faithfulness, per answer", score: { value: m.faithfulness_mean_per_answer, over: m.n_judged, label: "judged answers" },
          definition: "Mean of each answer's supported-claim ratio, so long answers do not dominate." },
        { measure: "Correct, of answered", ratio: pair(m.correct, m.n_answered_answerable),
          definition: `Judge verdict against the reference answer, over answered answerable questions. Partial ${m.partial ?? 0}, wrong ${m.wrong ?? 0}.` },
        { measure: "Correct, of all answerable", ratio: pair(m.correct, m.n_answerable),
          definition: "The same verdict over every answerable question: refusals count as not correct." },
      ],
    },
    {
      question: "Fast enough?",
      rows: [
        { measure: "Latency, all questions", latency: { p50: m.latency_ms_p50, p95: m.latency_ms_p95, n: m.n ?? report.n, max: maxLat },
          definition: "End-to-end pipeline time per question, including the hosted LLM call." },
        { measure: "Latency, answered only", latency: { p50: m.latency_ms_p50_answered, p95: m.latency_ms_p95_answered, n: m.n_answered_answerable, max: maxLat },
          definition: "Excludes refusals and blocks, which stop before generation." },
      ],
    },
  ];
}

function Result({ m }: { m: Measure }) {
  const nw = "md:whitespace-nowrap";
  if (m.ratio !== undefined) {
    if (!m.ratio) return <span className="text-ink-3">n/a</span>;
    return (
      <span className={nw}>
        <span className="text-lg font-semibold text-ink">{m.ratio.num}/{m.ratio.den}</span>
        <span className="ml-2 text-sm text-ink-2">{pct(m.ratio.num, m.ratio.den)}</span>
      </span>
    );
  }
  if (m.score) {
    return (
      <span className={nw}>
        <span className="text-lg font-semibold text-ink">{fmtScore(m.score.value, 3)}</span>
        <span className="ml-2 text-sm text-ink-2">mean of {m.score.over ?? "–"}</span>
      </span>
    );
  }
  if (m.latency) {
    return (
      <span className={nw}>
        <span className="text-lg font-semibold text-ink">{fmtMs(m.latency.p50)}</span>
        <span className="mx-1.5 text-ink-3">/</span>
        <span className="text-lg font-semibold text-ink">{fmtMs(m.latency.p95)}</span>
        <span className="ml-2 text-sm text-ink-2">p50 / p95, n = {m.latency.n ?? "–"}</span>
      </span>
    );
  }
  return null;
}

function Bar({ m }: { m: Measure }) {
  const track = "relative h-2.5 w-full overflow-hidden rounded-sm bg-subtle ring-1 ring-line ring-inset";
  let frac: number | null = null;
  if (m.ratio) frac = m.ratio.den ? m.ratio.num / m.ratio.den : null;
  if (m.score && m.score.value != null) frac = m.score.value;
  if (frac != null) {
    return (
      <div className={track} role="img" aria-label={`${Math.round(frac * 100)} percent`}>
        <div className={cn("h-full rounded-sm", m.lowerIsBetter ? "bg-warn" : "bg-data")} style={{ width: `${Math.min(1, frac) * 100}%` }} />
      </div>
    );
  }
  if (m.latency && m.latency.max > 0 && m.latency.p50 != null && m.latency.p95 != null) {
    const { p50, p95, max } = m.latency;
    return (
      <div className={track} role="img" aria-label={`p50 ${fmtMs(p50)}, p95 ${fmtMs(p95)}, slowest ${fmtMs(max)}`}
        title={`axis 0 to ${fmtMs(max)} (slowest question)`}>
        <div className="absolute inset-y-0 left-0 rounded-sm bg-data-2" style={{ width: `${(p95 / max) * 100}%` }} />
        <div className="absolute inset-y-0 left-0 rounded-sm bg-data" style={{ width: `${(p50 / max) * 100}%` }} />
      </div>
    );
  }
  return <span className="text-ink-3">–</span>;
}

/** Is the system trustworthy enough? Every measure with its denominator, a proportion bar and its definition. */
export function QualitySummary({ report }: { report: EvalReport }) {
  const groups = qualityGroups(report);
  return (
    <Panel title="Quality summary" flush question="Every measure, with its denominator"
      info="Bars show the proportion. Latency bars run from 0 to the slowest question: dark is p50, light is p95. Hover the info icon next to a measure for its definition.">
      <table className="block w-full border-collapse border-t border-line text-cell tnum md:table md:border-t-0">
        <colgroup>
          <col className="md:w-[260px] lg:w-[300px]" /><col className="md:w-[260px] lg:w-[300px]" /><col />
        </colgroup>
        <thead className="hidden md:table-header-group">
          <tr className="text-left text-sm text-ink-2">
            <th className="h-11 border-y border-line bg-subtle pl-6 pr-3 font-medium">measure</th>
            <th className="border-y border-line bg-subtle px-3 font-medium">result</th>
            <th className="border-y border-line bg-subtle pl-3 pr-6 font-medium">proportion</th>
          </tr>
        </thead>
        <tbody className="block md:table-row-group">
          {groups.map((g) => (
            <Fragment key={g.question}>
              <tr className="block bg-subtle md:table-row md:bg-transparent">
                <th colSpan={3} scope="colgroup" className="block border-b border-line py-2 pl-6 text-left text-base font-semibold text-ink md:table-cell md:pb-2 md:pt-5">
                  {g.question}
                </th>
              </tr>
              {g.rows.map((m) => (
                <tr key={m.measure} className="block border-b border-line px-6 py-3 md:table-row md:px-0 md:py-0">
                  <td className="block text-ink md:table-cell md:h-12 md:py-2 md:pl-6 md:pr-3">
                    <span className="inline-flex items-center gap-1">{m.measure}<InfoTip label={`Definition of ${m.measure}`}>{m.definition}</InfoTip></span>
                  </td>
                  <td className="mt-0.5 block md:table-cell md:px-3 md:py-2"><Result m={m} /></td>
                  <td className="mt-2 block md:table-cell md:py-2 md:pl-3 md:pr-6"><div className="max-w-md"><Bar m={m} /></div></td>
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}
