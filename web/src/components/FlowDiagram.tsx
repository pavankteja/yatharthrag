import { ArrowDownWideNarrow, BookCheck, CircleAlert, FileCheck2, MessageSquareText, Search, ShieldCheck, ShieldX, Sparkles, TriangleAlert, UserRoundX } from "lucide-react";
import type { ReactNode } from "react";
import { stageLabel } from "@/lib/stages";
import { cn } from "@/lib/utils";
import type { Health } from "@/types";

/** How a question becomes an answer, at a glance. The main row is the happy path; each early exit drops below
 *  the stage that decides it. Every exit here is a real branch in `yatharthrag/pipeline.py` (the UI always asks
 *  in hybrid_rerank mode, so "no passages" is the same exit as "score below τ"):
 *  - Safety check: an injection rule fires -> blocked, no LLM call
 *  - Re-rank: top re-rank score below τ (or nothing found) -> refused, no LLM call
 *  - Answer: the model replies NOT_FOUND -> refused; the LLM is unreachable -> error
 *  - Verify cites: no citation survives validation -> refused
 *  Stage names match the live stepper (`lib/stages.ts`). */
export function FlowDiagram({ health }: { health: Health | null }) {
  return (
    <figure className="m-0" role="img"
      aria-label="Question, mask PII, safety check, search, re-rank, answer, verify cites, cited answer. Exits: safety check blocks injections; re-rank refuses when the top score is below tau; answer refuses when the model finds nothing, or errors when the LLM is down; verify cites refuses when no citation is valid. Every outcome is written to the audit log.">
      <Stacked health={health} />
      <div className="hidden items-start xl:flex">
        <Step icon={MessageSquareText} label="Question" />
        <Arrow />
        <Step icon={UserRoundX} label={stageLabel("pii")} sub="PAN, Aadhaar +3" hint="PAN, Aadhaar, account no., email, mobile" />
        <Arrow />
        <Step icon={ShieldCheck} label={stageLabel("injection")} sub="rule filter">
          <Exit tone="bad" icon={ShieldX} label="Blocked" sub={<>injection rule<br />no LLM call</>} />
        </Step>
        <Arrow />
        <Step icon={Search} label={stageLabel("retrieve")}
          sub={health ? `${health.index_chunks} passages` : "keyword + vector"} />
        <Arrow />
        <Step icon={ArrowDownWideNarrow} label={stageLabel("rerank")} sub="keep top 5">
          <Exit tone="warn" icon={CircleAlert} label="Refused" sub={<>top score &lt; τ<br />no LLM call</>} />
        </Step>
        <Arrow />
        <Step icon={Sparkles} label={stageLabel("generate")} sub="sources only">
          <Exit tone="warn" icon={CircleAlert} label="Refused" sub={<span className="font-mono">NOT_FOUND</span>}>
            <Card tone="err" icon={TriangleAlert} label="Error" sub="LLM down" />
          </Exit>
        </Step>
        <Arrow />
        <Step icon={BookCheck} label={stageLabel("validate")} sub="cites ⊂ top 5">
          <Exit tone="warn" icon={CircleAlert} label="Refused" sub="0 valid cites" />
        </Step>
        <Arrow tone="ok" />
        <div className="flex w-[176px] shrink-0 flex-col items-center">
          <Card tone="ok" icon={FileCheck2} label="Cited answer" sub={<span className="font-mono">[doc ¶para p.page]</span>} big />
        </div>
      </div>
    </figure>
  );
}

interface Row { icon: typeof Search; label: string; sub: string; exits?: { tone: Exclude<Tone, "line">; icon: typeof Search; label: string; sub: string }[] }

/** Narrow screens: the same stages top to bottom, each early exit beside the stage that decides it. */
function Stacked({ health }: { health: Health | null }) {
  const rows: Row[] = [
    { icon: MessageSquareText, label: "Question", sub: "typed or picked" },
    { icon: UserRoundX, label: stageLabel("pii"), sub: "PAN, Aadhaar +3" },
    { icon: ShieldCheck, label: stageLabel("injection"), sub: "rule filter",
      exits: [{ tone: "bad", icon: ShieldX, label: "Blocked", sub: "injection rule, no LLM call" }] },
    { icon: Search, label: stageLabel("retrieve"), sub: health ? `${health.index_chunks} passages` : "keyword + vector" },
    { icon: ArrowDownWideNarrow, label: stageLabel("rerank"), sub: "keep top 5",
      exits: [{ tone: "warn", icon: CircleAlert, label: "Refused", sub: "top score < τ, no LLM call" }] },
    { icon: Sparkles, label: stageLabel("generate"), sub: "sources only",
      exits: [{ tone: "warn", icon: CircleAlert, label: "Refused", sub: "NOT_FOUND" },
        { tone: "err", icon: TriangleAlert, label: "Error", sub: "LLM down" }] },
    { icon: BookCheck, label: stageLabel("validate"), sub: "cites ⊂ top 5",
      exits: [{ tone: "warn", icon: CircleAlert, label: "Refused", sub: "0 valid cites" }] },
  ];
  return (
    <ol className="xl:hidden">
      {rows.map((r) => {
        const Icon = r.icon;
        return (
          <li key={r.label} className="relative flex gap-3 pb-3.5">
            <span aria-hidden className="absolute bottom-0 left-[19px] top-10 w-0.5 bg-line-strong" />
            <span className="relative flex size-10 shrink-0 items-center justify-center rounded-full bg-accent-weak text-accent ring-1 ring-accent/25">
              <Icon aria-hidden size={20} />
            </span>
            <div className="min-w-0 flex-1 pt-1.5">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-base font-semibold leading-5 text-ink">{r.label}</span>
                <span className="text-sm text-ink-3">{r.sub}</span>
              </div>
              {r.exits && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {r.exits.map((x) => {
                    const XIcon = x.icon;
                    return (
                      <div key={x.label + x.sub} className={cn("flex items-start gap-1.5 rounded-md border px-2.5 py-1.5", TONE[x.tone].card)}>
                        <XIcon aria-hidden size={16} className="mt-0.5 shrink-0" />
                        <div className="text-sm leading-[18px]"><span className="font-semibold">{x.label}</span> <span className="text-ink-2">{x.sub}</span></div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </li>
        );
      })}
      <li className="flex gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-ok/10 text-ok ring-1 ring-ok/40">
          <FileCheck2 aria-hidden size={20} />
        </span>
        <div className="min-w-0 flex-1 rounded-md border border-ok/45 bg-ok/8 px-3 py-1.5 text-ok">
          <div className="text-base font-semibold leading-5">Cited answer</div>
          <div className="font-mono text-sm text-ink-2">[doc ¶para p.page]</div>
        </div>
      </li>
    </ol>
  );
}

const NODE = 48; // circle diameter: arrows sit on its centre line

function Step({ icon: Icon, label, sub, hint, children }: {
  icon: typeof Search; label: string; sub?: string; hint?: string; children?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col items-center text-center">
      <span style={{ width: NODE, height: NODE }}
        className="flex items-center justify-center rounded-full bg-accent-weak text-accent ring-1 ring-accent/25">
        <Icon aria-hidden size={22} />
      </span>
      <span className="mt-2 whitespace-nowrap text-base font-semibold leading-5 text-ink">{label}</span>
      {sub && <span title={hint} className="mt-0.5 whitespace-nowrap text-sm leading-4 text-ink-3">{sub}</span>}
      {children}
    </div>
  );
}

const TONE = {
  ok: { card: "border-ok/45 bg-ok/8 text-ok", stroke: "var(--c-green)" },
  warn: { card: "border-warn/55 bg-warn/10 text-warn-dark", stroke: "var(--c-amber)" },
  bad: { card: "border-bad/45 bg-bad/8 text-bad", stroke: "var(--c-red)" },
  err: { card: "border-err/45 bg-err/8 text-err", stroke: "var(--c-slate)" },
  line: { card: "", stroke: "var(--c-border-strong)" },
};
type Tone = keyof typeof TONE;

/** Horizontal step arrow, drawn on the node centre line. */
function Arrow({ tone = "line" }: { tone?: Tone }) {
  return (
    <svg aria-hidden width="40" height="18" viewBox="0 0 40 18" className="shrink-0" style={{ marginTop: NODE / 2 - 9 }}>
      <line x1="2" y1="9" x2="28" y2="9" stroke={TONE[tone].stroke} strokeWidth="2.5" strokeLinecap="round" />
      <path d="M26 2.5 L38 9 L26 15.5 Z" fill={TONE[tone].stroke} />
    </svg>
  );
}

/** An early exit: a coloured down arrow from the stage that decides it, then the outcome (or outcomes). */
function Exit({ tone, icon, label, sub, children }: {
  tone: Exclude<Tone, "line">; icon: typeof Search; label: string; sub: ReactNode; children?: ReactNode;
}) {
  const c = TONE[tone].stroke;
  return (
    <div className="flex w-full flex-col items-center">
      <svg aria-hidden width="18" height="34" viewBox="0 0 18 34" className="mt-1.5">
        <line x1="9" y1="2" x2="9" y2="22" stroke={c} strokeWidth="2.5" strokeLinecap="round" />
        <path d="M2.5 20 L9 32 L15.5 20 Z" fill={c} />
      </svg>
      <div className="flex w-full flex-col items-center gap-1.5">
        <Card tone={tone} icon={icon} label={label} sub={sub} />
        {children}
      </div>
    </div>
  );
}

function Card({ tone, icon: Icon, label, sub, big }: {
  tone: Exclude<Tone, "line">; icon: typeof Search; label: string; sub: ReactNode; big?: boolean;
}) {
  return (
    <div className={cn("rounded-md border px-2 text-center", big ? "w-full py-2.5" : "w-[116px] py-1.5", TONE[tone].card)}>
      <div className="flex items-center justify-center gap-1.5 text-base font-semibold leading-5">
        <Icon aria-hidden size={big ? 20 : 17} className="shrink-0" />{label}
      </div>
      <div className="mt-0.5 whitespace-nowrap text-sm leading-[18px] text-ink-2">{sub}</div>
    </div>
  );
}
