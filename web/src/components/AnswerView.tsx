import { Fragment, useState, type ReactNode } from "react";
import { ArrowRight, CircleAlert, CircleCheck, ShieldX } from "lucide-react";
import type { AskState } from "@/lib/askState";
import { displayedAnswer } from "@/lib/askState";
import { fmtMs } from "@/lib/format";
import { REFUSAL_TEXT } from "@/lib/outcome";
import { cn } from "@/lib/utils";
import type { AskResponse, Citation } from "@/types";
import { ErrorState } from "./StateViews";
import { Badge } from "./ui/badge";

const LABEL = /\[([\w.\-]+) ¶([^\[\]]*?) p\.(\d+)\]/g;

/** Index of the citation that a `[doc ¶para p.N]` label refers to, or -1. */
export function citationIndex(citations: Citation[], doc: string, para: string, page: number): number {
  const exact = citations.findIndex((c) => c.doc_id === doc && String(c.para ?? "") === para && c.page === page);
  if (exact !== -1) return exact;
  return citations.findIndex((c) => c.doc_id === doc && c.page === page);
}

/** Answer text with citation chips. Exactly one chip is highlighted: the one clicked, or (after stepping
 *  through citations in the source viewer) the first chip that refers to the selected citation. */
function renderCited(text: string, citations: Citation[], selected: number, activeChip: number | null,
  onChip: (chip: number, citation: number) => void): ReactNode[] {
  const matches = [...text.matchAll(LABEL)];
  const idxs = matches.map((m) => citationIndex(citations, m[1], m[2], Number(m[3])));
  const lit = activeChip != null && idxs[activeChip] === selected ? activeChip : idxs.indexOf(selected);
  const out: ReactNode[] = [];
  let last = 0;
  for (const [chip, m] of matches.entries()) {
    const at = m.index ?? 0;
    if (at > last) out.push(<Fragment key={`t${at}`}>{text.slice(last, at)}</Fragment>);
    const idx = idxs[chip];
    out.push(
      <button key={`c${at}`} onClick={() => idx !== -1 && onChip(chip, idx)} disabled={idx === -1} aria-pressed={chip === lit}
        title={idx === -1 ? "Citation not matched" : `Show source ${idx + 1}`}
        className={cn("mx-0.5 relative inline-flex h-8 items-center whitespace-nowrap rounded border px-2 align-[2px] after:absolute after:-inset-y-1.5 after:inset-x-0 after:content-[''] md:h-7 md:after:hidden font-mono text-[15px] font-medium leading-none transition-colors",
          chip === lit ? "border-accent bg-accent text-white" : "border-accent/50 bg-accent-weak text-accent hover:border-accent hover:bg-accent-mid")}>
        {m[1]} ¶{m[2]} p.{m[3]}
      </button>,
    );
    last = at + m[0].length;
  }
  if (last < text.length) out.push(<Fragment key="tail">{text.slice(last)}</Fragment>);
  return out;
}

export function OutcomeBadge({ r }: { r: AskResponse }) {
  const big = "h-8 px-3 text-base";
  if (r.blocked) return <Badge tone="red" className={big}><ShieldX aria-hidden size={18} />Blocked as prompt injection</Badge>;
  if (r.refused) return <Badge tone="amber" className={big}><CircleAlert aria-hidden size={18} />Refused: {REFUSAL_TEXT[r.refusal_reason ?? ""] ?? r.refusal_reason}</Badge>;
  const n = r.citations.length;
  return <Badge tone="green" className={big}><CircleCheck aria-hidden size={18} />Answered with {n} citation{n === 1 ? "" : "s"}</Badge>;
}

export function AnswerView({ state, selected, onCite, onShowEvidence, onRetry }: {
  state: AskState; selected: number; onCite: (i: number) => void; onShowEvidence: () => void; onRetry: () => void;
}) {
  const { text, provisional } = displayedAnswer(state);
  const r = state.final;
  const sources = state.sources;
  const [activeChip, setActiveChip] = useState<number | null>(null);
  return (
    <section className="border-b border-line px-4 pb-6 pt-4 md:px-6 md:pb-7 md:pt-5" aria-labelledby="answer-h"
      data-outcome={r ? (r.blocked ? "blocked" : r.refused ? "refused" : "answered") : undefined}>
      <h2 id="answer-h" className="sr-only">Answer</h2>
      <div className="mb-4 flex min-h-8 flex-wrap items-center gap-x-3 gap-y-2">
        {r && <OutcomeBadge r={r} />}
        {r && (
          <span className="text-base text-ink-2 tnum">
            in <span className="font-semibold text-ink">{fmtMs(r.latency_ms)}</span>
            {r.model && <> using <span className="font-mono text-sm">{r.model}</span></>}
          </span>
        )}
        {state.phase === "streaming" && <Badge tone="blue" className="h-8 px-3 text-base">{text ? "Generating draft" : "Running pipeline"}</Badge>}
        {state.phase === "error" && <Badge tone="slate" className="h-8 px-3 text-base">Backend unavailable</Badge>}
      </div>
      {state.phase === "streaming" && !text && (
        <div className="max-w-[72ch] space-y-3" aria-busy="true" aria-label="Running pipeline">
          {[100, 94, 97, 62].map((w) => <div key={w} className="h-3.5 animate-pulse rounded-sm bg-line" style={{ width: `${w}%` }} />)}
        </div>
      )}
      {state.phase === "error" && state.error && (
        <ErrorState what={`${state.error.backend ?? "Backend"} LLM backend unavailable`} onRetry={onRetry}
          message={/429/.test(state.error.message)
            ? `${state.error.message}: the provider is rate-limiting requests. Retry in a minute, or switch the model to Local.`
            : state.error.message} />
      )}
      {provisional && text && state.phase === "streaming" && (
        <p className="max-w-[72ch] whitespace-pre-wrap text-reading text-ink-3" aria-live="polite">
          {text.replace(/\[(S\d+)\]/g, (_, id: string) => (sources[id] ? sources[id].label : `[${id}]`))}
        </p>
      )}
      {r && !r.blocked && !r.refused && (
        <p className="max-w-[68ch] whitespace-pre-wrap text-answer text-ink">
          {renderCited(text, r.citations, selected, activeChip, (chip, i) => { setActiveChip(chip); onCite(i); })}
        </p>
      )}
      {r?.refused && (
        <div className="flex max-w-[72ch] gap-3 rounded-md border border-warn/50 bg-warn/8 px-4 py-4">
          <CircleAlert aria-hidden size={22} className="mt-0.5 shrink-0 text-warn-dark" />
          <div className="min-w-0">
            <p className="text-answer text-ink">{r.answer}</p>
            <Facts items={r.refusal_reason === "below_threshold" ? ["Best passage below τ", "Model not asked"]
              : r.refusal_reason === "no_valid_citation" ? ["No citation matched a passage", "Answer discarded"]
                : ["Model: not in the passages"]} />
            <button onClick={onShowEvidence} className="mt-1 inline-flex min-h-11 items-center gap-1 text-base font-medium text-accent hover:underline">
              See the {r.retrieved.length} passages it considered<ArrowRight aria-hidden size={16} />
            </button>
          </div>
        </div>
      )}
      {r?.blocked && (
        <div className="flex max-w-[72ch] gap-3 rounded-md border border-bad/40 bg-bad/5 px-4 py-4">
          <ShieldX aria-hidden size={22} className="mt-0.5 shrink-0 text-bad" />
          <div className="min-w-0">
            <p className="text-answer text-ink">{r.answer}</p>
            <Facts items={[<>Rule <code className="font-mono text-ink">{r.block_reason}</code></>, "LLM not called", "Nothing retrieved"]} />
          </div>
        </div>
      )}
    </section>
  );
}

/** Short facts about a refusal or block, as chips instead of a sentence. */
function Facts({ items }: { items: ReactNode[] }) {
  return (
    <ul className="mt-3 flex flex-wrap gap-2">
      {items.map((t, i) => <li key={i} className="inline-flex h-7 items-center gap-1 rounded border border-line-strong bg-surface px-2 text-sm text-ink-2">{t}</li>)}
    </ul>
  );
}
