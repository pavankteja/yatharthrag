import { Fragment, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronRight, TriangleAlert } from "lucide-react";
import { PERSONA_LABEL } from "@/lib/chart";
import { fmtMs, fmtScore } from "@/lib/format";
import { evalOutcome, isFailure, OUTCOME_META, OUTCOME_ORDER, REFUSAL_TEXT, type Outcome } from "@/lib/outcome";
import { cn } from "@/lib/utils";
import type { EvalQuestion } from "@/types";
import type { OutcomeFilter } from "./OutcomeBreakdown";
import { Panel } from "./Panel";
import { Badge } from "./ui/badge";
import { Select } from "./ui/select";

type SortKey = "id" | "persona" | "outcome" | "hit" | "cite" | "faith" | "correct" | "latency";
const TH = "sticky top-0 z-[1] h-11 border-b border-line bg-subtle px-3 text-left text-sm font-medium text-ink-2 whitespace-nowrap";
const TD = "px-3 py-2";
const FSEL = "h-11 w-full justify-start md:h-9 md:w-auto [&>svg:last-child]:ml-auto";
const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "id", label: "id" }, { value: "persona", label: "persona" }, { value: "outcome", label: "outcome" }, { value: "hit", label: "hit rank" },
  { value: "cite", label: "citation" }, { value: "faith", label: "faithfulness" }, { value: "correct", label: "correctness" }, { value: "latency", label: "latency" },
];
const CORRECT_RANK: Record<string, number> = { correct: 0, partial: 1, wrong: 2 };

function sortValue(q: EvalQuestion, k: SortKey): number | string {
  switch (k) {
    case "id": return q.id;
    case "persona": return q.persona;
    case "outcome": return OUTCOME_ORDER.indexOf(evalOutcome(q));
    case "hit": return q.hit_rank ?? 99;
    case "cite": return q.cited_gold == null ? 2 : q.cited_gold ? 0 : 1;
    case "faith": return q.faithfulness && q.faithfulness.claims ? q.faithfulness.supported / q.faithfulness.claims : 2;
    case "correct": return q.correctness ? CORRECT_RANK[q.correctness] ?? 3 : 4;
    case "latency": return q.latency_ms ?? 0;
  }
}

export function QuestionTable({ questions, tau, outcomeFilter, onOutcomeFilter }: {
  questions: EvalQuestion[]; tau: number; outcomeFilter: OutcomeFilter | null; onOutcomeFilter: (f: OutcomeFilter | null) => void;
}) {
  const [type, setType] = useState("all");
  const [persona, setPersona] = useState("all");
  const [failuresOnly, setFailuresOnly] = useState(false);
  const [sort, setSort] = useState<{ k: SortKey; dir: 1 | -1 }>({ k: "id", dir: 1 });
  const [open, setOpen] = useState<string | null>(null);

  const outcomeValue = outcomeFilter ? `${outcomeFilter.type}|${outcomeFilter.outcome}` : "all";
  const rows = useMemo(() => {
    const out = questions.filter((q) =>
      (type === "all" || q.type === type) && (persona === "all" || q.persona === persona) &&
      (!failuresOnly || isFailure(q)) &&
      (!outcomeFilter || (q.type === outcomeFilter.type && evalOutcome(q) === outcomeFilter.outcome)));
    return out.sort((a, b) => {
      const va = sortValue(a, sort.k), vb = sortValue(b, sort.k);
      return (va < vb ? -1 : va > vb ? 1 : 0) * sort.dir;
    });
  }, [questions, type, persona, failuresOnly, outcomeFilter, sort]);

  const types = [...new Set(questions.map((q) => q.type))];
  const personas = [...new Set(questions.map((q) => q.persona))];
  const outcomes = [...new Set(questions.map((q) => `${q.type}|${evalOutcome(q)}`))];
  const failures = questions.filter(isFailure).length;
  const hasQuestion = questions.some((q) => q.question);

  const head = (k: SortKey, label: string, cls = "") => (
    <th className={cn(TH, cls)}
      aria-sort={sort.k === k ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
      <button onClick={() => setSort((s) => ({ k, dir: s.k === k ? (-s.dir as 1 | -1) : 1 }))}
        className={cn("inline-flex items-center gap-1 hover:text-ink", sort.k === k && "text-ink")}>
        {label}
        {sort.k === k
          ? (sort.dir === 1 ? <ArrowUp aria-hidden size={14} /> : <ArrowDown aria-hidden size={14} />)
          : <ArrowUpDown aria-hidden size={14} className="text-line-strong" />}
      </button>
    </th>
  );

  return (
    <Panel title="Questions" flush
      badge={<span className="rounded bg-bad/10 px-2 py-0.5 text-sm font-semibold text-bad tnum">{failures}/{questions.length} not as expected</span>}
      question="Click a row for details"
      info="Every eval item with the judge's verdict. Expected outcome: a correct answer for answerable items, a refusal for out-of-scope ones, a block for injections.">
      <div className="flex flex-col gap-2 border-t border-line px-6 py-3 md:flex-row md:flex-wrap md:items-center md:gap-3">
        <Select className={FSEL} label="Type" value={type} onChange={setType} options={[{ value: "all", label: "All" }, ...types.map((t) => ({ value: t, label: t }))]} />
        <Select className={FSEL} label="Persona" value={persona} onChange={setPersona}
          options={[{ value: "all", label: "All" }, ...personas.map((p) => ({ value: p, label: PERSONA_LABEL[p] ?? p }))]} />
        <Select className={FSEL} label="Outcome" value={outcomeValue}
          onChange={(v) => { if (v === "all") onOutcomeFilter(null); else { const [t, o] = v.split("|"); onOutcomeFilter({ type: t, outcome: o as Outcome }); } }}
          options={[{ value: "all", label: "All" }, ...outcomes.map((v) => { const [t, o] = v.split("|"); return { value: v, label: `${t}: ${OUTCOME_META[o as Outcome].label}` }; })]} />
        <div className="flex gap-2 lg:hidden">
          <Select className={cn(FSEL, "flex-1")} label="Sort" value={sort.k} onChange={(k) => setSort({ k, dir: 1 })}
            options={SORT_OPTIONS} />
          <button type="button" onClick={() => setSort((s) => ({ ...s, dir: (-s.dir as 1 | -1) }))}
            aria-label={sort.dir === 1 ? "Ascending, tap for descending" : "Descending, tap for ascending"}
            className="inline-flex size-11 shrink-0 items-center justify-center rounded border border-line-strong text-ink">
            {sort.dir === 1 ? <ArrowUp aria-hidden size={18} /> : <ArrowDown aria-hidden size={18} />}
          </button>
        </div>
        <label className="flex h-11 cursor-pointer items-center gap-2 rounded border border-line-strong px-3 text-sm text-ink hover:border-ink-3 md:h-9">
          <input type="checkbox" checked={failuresOnly} onChange={(e) => setFailuresOnly(e.target.checked)} className="size-5 accent-[var(--c-accent)] md:size-4" />
          Failures only
        </label>
        <span className="text-sm text-ink-2 tnum md:ml-auto">{rows.length} of {questions.length} shown</span>
      </div>
      <ul className="divide-y divide-line border-t border-line lg:hidden">
        {rows.map((q) => {
          const o = evalOutcome(q);
          const expanded = open === q.id;
          return (
            <li key={q.id} className={expanded ? "bg-accent-weak" : undefined}>
              <button type="button" aria-expanded={expanded} aria-controls={`qc-${q.id}`} onClick={() => setOpen(expanded ? null : q.id)}
                className="block min-h-11 w-full px-6 py-3 text-left">
                <div className="flex items-center gap-2">
                  <ChevronRight aria-hidden size={18} className={cn("shrink-0 text-ink-3 transition-transform", expanded && "rotate-90 text-accent")} />
                  <span className="font-mono text-sm text-ink">{q.id}</span>
                  {isFailure(q) && <TriangleAlert size={16} className="text-bad" aria-label="unexpected outcome" />}
                  <span className="ml-auto"><Badge tone={OUTCOME_META[o].tone}>{OUTCOME_META[o].label}</Badge></span>
                </div>
                <p className={cn("mt-1 text-cell text-ink", !expanded && "line-clamp-2")}>
                  <span className="mr-2 text-sm text-ink-3">{q.type}</span>{q.question ?? q.answer ?? ""}
                </p>
                <dl className="mt-2 grid grid-cols-3 gap-x-3 gap-y-1 text-sm tnum">
                  <Stat label="Hit rank" value={q.type !== "answerable" ? "–" : q.hit_rank ?? <span className="text-wrong">miss</span>} />
                  <Stat label="Citation" value={q.cited_gold == null ? "–" : q.cited_gold ? "gold" : <span className="text-wrong">not gold</span>} />
                  <Stat label="Faithful" value={q.faithfulness && q.faithfulness.claims ? `${q.faithfulness.supported}/${q.faithfulness.claims}` : "–"} />
                  <Stat label="Correct" value={q.correctness ?? "–"} />
                  <Stat label="Latency" value={fmtMs(q.latency_ms)} />
                  <Stat label="Persona" value={PERSONA_LABEL[q.persona] ?? q.persona} />
                </dl>
              </button>
              {expanded && <div id={`qc-${q.id}`} className="border-t border-line bg-subtle px-6 pb-5 pt-4"><QuestionDetail q={q} tau={tau} /></div>}
            </li>
          );
        })}
      </ul>
      <div className="hidden max-h-[760px] overflow-auto border-t border-line lg:block">
        <table className="w-full border-collapse text-cell tnum">
          <thead>
            <tr className="text-left">
              {head("id", "id", "pl-6")}
              {head("persona", "persona")}
              <th className={TH}>{hasQuestion ? "type and question" : "type and model answer"}</th>
              {head("outcome", "outcome")}
              {head("hit", "hit rank", "text-right")}
              {head("cite", "citation")}
              {head("faith", "faithfulness", "text-right")}
              {head("correct", "correctness")}
              {head("latency", "latency", "pr-6 text-right")}
            </tr>
          </thead>
          <tbody>
            {rows.map((q) => {
              const o = evalOutcome(q);
              const fail = isFailure(q);
              const expanded = open === q.id;
              return (
                <Fragment key={q.id}>
                  <tr data-qrow onClick={() => setOpen(expanded ? null : q.id)}
                    className={cn("h-11 cursor-pointer border-b border-line hover:bg-subtle", expanded && "bg-accent-weak hover:bg-accent-weak")}>
                    <td className="py-2 pl-4 pr-3 whitespace-nowrap">
                      <button aria-expanded={expanded} aria-controls={`qd-${q.id}`} aria-label={`${q.id} details`}
                        onClick={(e) => { e.stopPropagation(); setOpen(expanded ? null : q.id); }}
                        onKeyDown={(e) => {
                          const row = e.currentTarget.closest("tr");
                          const step = (dir: "next" | "prev") => {
                            let s = dir === "next" ? row?.nextElementSibling : row?.previousElementSibling;
                            while (s && !s.hasAttribute("data-qrow")) s = dir === "next" ? s.nextElementSibling : s.previousElementSibling;
                            s?.querySelector<HTMLButtonElement>("button")?.focus();
                          };
                          if (e.key === "ArrowDown") { e.preventDefault(); step("next"); }
                          if (e.key === "ArrowUp") { e.preventDefault(); step("prev"); }
                        }}
                        className="inline-flex items-center gap-1.5 rounded font-mono text-sm text-ink">
                        <ChevronRight aria-hidden size={16} className={cn("text-ink-3 transition-transform", expanded && "rotate-90 text-accent")} />
                        {q.id}
                        {fail ? <TriangleAlert size={15} className="text-bad" aria-label="unexpected outcome" /> : <span className="w-[15px]" />}
                      </button>
                    </td>
                    <td className={cn(TD, "whitespace-nowrap text-ink-2")}>{PERSONA_LABEL[q.persona] ?? q.persona}</td>
                    <td className={cn(TD, "max-w-[440px] truncate text-ink")} title={q.question ?? q.answer}>
                      <span className="mr-2 text-sm text-ink-3">{q.type}</span>{q.question ?? q.answer ?? ""}
                    </td>
                    <td className={TD}><Badge tone={OUTCOME_META[o].tone}>{OUTCOME_META[o].label}</Badge></td>
                    <td className={cn(TD, "text-right")}>{q.type !== "answerable" ? "–" : q.hit_rank ?? <span className="text-wrong">miss</span>}</td>
                    <td className={cn(TD, "whitespace-nowrap")}>{q.cited_gold == null ? <span className="text-ink-3">–</span> : q.cited_gold ? "gold" : <span className="text-wrong">not gold</span>}</td>
                    <td className={cn(TD, "text-right")}>{q.faithfulness && q.faithfulness.claims ? `${q.faithfulness.supported}/${q.faithfulness.claims}` : "–"}</td>
                    <td className={TD}>{q.correctness ?? <span className="text-ink-3">–</span>}</td>
                    <td className={cn(TD, "pr-6 text-right font-mono text-sm whitespace-nowrap")}>{fmtMs(q.latency_ms)}</td>
                  </tr>
                  {expanded && (
                    <tr id={`qd-${q.id}`} className="border-b border-line bg-subtle">
                      <td colSpan={9} className="px-6 pb-6 pt-4"><QuestionDetail q={q} tau={tau} /></td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
        {!rows.length && <p className="px-6 py-6 text-base text-ink-2">No questions match these filters.</p>}
      </div>
    </Panel>
  );
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return <div className="min-w-0"><dt className="text-ink-3">{label}</dt><dd className="break-words text-ink">{value}</dd></div>;
}

const sameRef = (a: { doc_id: string; page: number }, b: { doc_id: string; page: number }) =>
  a.doc_id === b.doc_id && a.page === b.page;

const H4 = "mb-1.5 mt-5 text-sm font-semibold text-ink-2 first:mt-0";

function QuestionDetail({ q, tau }: { q: EvalQuestion; tau: number }) {
  const rationale = q.judge_rationale ?? q.faithfulness?.rationale;
  const gold = q.gold ?? [];
  return (
    <div className="grid grid-cols-1 gap-x-10 gap-y-5 text-cell lg:grid-cols-2">
      <div className="min-w-0">
        <h4 className={H4}>Question</h4>
        <p className="max-w-[70ch] text-base text-ink">{q.question ?? <span className="text-ink-3">Question text not available (eval/golden.jsonl, id {q.id}).</span>}</p>
        {q.tags?.length ? <div className="mt-2 flex flex-wrap gap-1.5">{q.tags.map((t) => <Badge key={t}>{t}</Badge>)}</div> : null}
        {q.reference && (<><h4 className={H4}>Reference answer</h4><p className="max-w-[70ch] text-ink">{q.reference}</p></>)}
        <h4 className={H4}>Retrieval</h4>
        <div className="flex flex-wrap gap-2 text-sm tnum">
          {q.type === "answerable" && <Badge tone={q.hit_rank != null ? "green" : "wrong"}>gold rank {q.hit_rank ?? "not in top 5"}</Badge>}
          <Badge tone={q.top_rerank != null && q.top_rerank < tau ? "amber" : "neutral"}>
            top score <span className="font-mono">{fmtScore(q.top_rerank, 4)}</span> {q.top_rerank != null && q.top_rerank < tau ? "<" : "≥"} τ <span className="font-mono">{fmtScore(tau, 4)}</span>
          </Badge>
          {q.top_rerank != null && q.top_rerank < tau && <Badge tone="amber">refused before generation</Badge>}
        </div>
      </div>
      <div className="min-w-0">
        <h4 className={H4}>Model answer</h4>
        {q.blocked ? <div className="flex gap-2"><Badge tone="red">Blocked</Badge><Badge>LLM not called</Badge></div>
          : q.refused ? <Badge tone="amber">Refused: {REFUSAL_TEXT[q.refusal_reason ?? ""] ?? q.refusal_reason}</Badge>
            : <p className="max-w-[70ch] whitespace-pre-wrap text-ink">{q.answer || "–"}</p>}
        {(q.citations?.length || gold.length) ? (
          <div className="mt-4 text-cell">
            <div className="hidden grid-cols-[38ch_1fr] border-b border-line-strong text-sm font-medium text-ink-2 md:grid">
              <div className="h-10 pr-3 leading-10">model cited</div><div className="leading-10">gold evidence (doc ¶ page, quote)</div>
            </div>
            {Array.from({ length: Math.max(q.citations?.length ?? 0, gold.length) }).map((_, i) => {
              const c = q.citations?.[i];
              const g = gold[i];
              const hit = c ? gold.some((x) => sameRef(x, c)) : false;
              return (
                <div key={i} className="grid grid-cols-1 gap-y-1 border-b border-line py-2 md:grid-cols-[38ch_1fr]">
                  <div className="min-w-0 pr-3">
                    {c ? <><span className="mb-1 block text-sm text-ink-2 md:hidden">Model cited</span>
                      <Badge tone={hit ? "green" : "wrong"} className="h-auto min-h-6 max-w-full whitespace-normal break-all py-0.5" title={hit ? "doc and page match a gold entry" : "no gold entry with this doc and page"}>
                        <span className="font-mono">{c.doc_id} ¶{c.para} p.{c.page}</span></Badge></> : null}
                  </div>
                  <div className="min-w-0">
                    {g ? <><span className="mb-1 block text-sm text-ink-2 md:hidden">Gold evidence</span>
                      <code className="break-all font-mono text-sm text-ink">{g.doc_id} ¶{g.para ?? "-"} p.{g.page}</code>{g.quote && <span className="mt-1 block text-ink-2">“{g.quote}”</span>}</> : null}
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}
        <h4 className={H4}>Judge</h4>
        <div className="flex flex-wrap gap-2 text-sm tnum">
          <Badge tone={q.correctness === "correct" ? "green" : q.correctness === "wrong" ? "wrong" : q.correctness === "partial" ? "amber" : "neutral"}>correctness {q.correctness ?? "–"}</Badge>
          {q.faithfulness && <Badge tone={q.faithfulness.supported === q.faithfulness.claims ? "green" : "amber"}>{q.faithfulness.supported} of {q.faithfulness.claims} claims supported</Badge>}
          {q.judge_error && <Badge tone="slate">judge error: {q.judge_error}</Badge>}
          {q.error && <Badge tone="slate">error: {q.error}</Badge>}
        </div>
        {rationale && <p className="mt-2 max-w-[70ch] text-ink">{rationale}</p>}
      </div>
    </div>
  );
}
