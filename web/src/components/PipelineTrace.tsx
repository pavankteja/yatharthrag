import { useState, type CSSProperties } from "react";
import { ChevronDown } from "lucide-react";
import type { StageState } from "@/lib/askState";
import { fmtScore } from "@/lib/format";
import { REFUSAL_TEXT, type Tone } from "@/lib/outcome";
import { stageLabel } from "@/lib/stages";
import { cn } from "@/lib/utils";
import type { StageStatus } from "@/types";
import { LatencyBar } from "./LatencyBar";
import { Badge } from "./ui/badge";

const STATUS: Record<StageStatus, { tone: Tone; label: string; dot: string }> = {
  pending: { tone: "neutral", label: "pending", dot: "bg-line-strong" },
  running: { tone: "blue", label: "running", dot: "bg-accent animate-pulse" },
  done: { tone: "green", label: "done", dot: "bg-ok" },
  blocked: { tone: "red", label: "blocked", dot: "bg-bad" },
  skipped: { tone: "neutral", label: "skipped", dot: "bg-data-2" },
  error: { tone: "slate", label: "error", dot: "bg-err" },
  not_run: { tone: "neutral", label: "not run", dot: "bg-line-strong" },
};

const n = (v: unknown) => (typeof v === "number" ? v : null);
const list = (v: unknown) => (Array.isArray(v) ? (v as string[]) : []);

/** One-line "why" for each stage, from the stage's detail payload. */
export function stageDetail(s: StageState): string {
  const d = s.detail ?? {};
  if (s.status === "pending") return "";
  if (s.status === "running") return "…";
  if (s.status === "not_run") return "not reached";
  switch (s.stage) {
    case "pii": {
      const found = list(d.found);
      const base = found.length ? `${found.join(", ")} masked (${n(d.count) ?? found.length})` : "no PII found";
      return d.truncated ? `${base}; question truncated` : base;
    }
    case "injection":
      return s.status === "blocked" ? `rule ${String(d.rule)} matched; LLM not called` : "no injection rule matched";
    case "route":
      return `intent ${String(d.intent ?? "answer")} (router not enabled)`;
    case "retrieve": {
      const cols = list(d.collections);
      return `BM25 ${n(d.bm25) ?? "–"} + vector ${n(d.dense) ?? "–"} → ${n(d.fused) ?? "–"} fused` +
        (cols.length ? `, collections: ${cols.join(", ")}` : "");
    }
    case "rerank":
      if (s.status === "skipped") return String(d.note ?? "skipped");
      return `top score ${fmtScore(n(d.top_score))} (τ ${fmtScore(n(d.tau))}), kept ${n(d.kept) ?? "–"}` +
        (n(d.top_score) != null && n(d.tau) != null && (n(d.top_score) as number) < (n(d.tau) as number) ? ", below τ so refused" : "");
    case "generate":
      if (s.status === "error") return `${String(d.backend ?? "backend")} unavailable: ${String(d.error ?? "")}`;
      return `${String(d.model ?? "")}, ${n(d.chars) ?? 0} chars`;
    case "validate": {
      const reason = d.reason ? `, refused: ${REFUSAL_TEXT[String(d.reason)] ?? String(d.reason)}` : "";
      return `${n(d.valid) ?? 0} valid, ${n(d.dropped) ?? 0} dropped${reason}`;
    }
    case "audit":
      return "audit row written (question stored as SHA-256)";
    default:
      return Object.keys(d).length ? JSON.stringify(d) : "";
  }
}

const fmtStageMs = (ms: number | null) => (ms == null ? "–" : ms < 1000 ? `${ms.toFixed(ms < 10 ? 1 : 0)} ms` : `${(ms / 1000).toFixed(2)} s`);

/** What the system did and why: one line of stages (status colour, name), the total time, and a toggle for the
 *  time budget and the full stage table with each stage's decision. */
export function PipelineTrace({ stages, totalMs }: { stages: StageState[]; totalMs: number | null }) {
  const [open, setOpen] = useState(false);
  // "route" is a placeholder the pipeline always skips; it stays in the timings table but not in the strip.
  const strip = stages.filter((s) => s.stage !== "route");
  return (
    <section className="px-4 pb-5 pt-4 md:px-6 md:pb-6 md:pt-5" aria-labelledby="trace-h">
      <h2 id="trace-h" className="sr-only">Pipeline stages</h2>
      <div className="flex flex-col gap-2 lg:flex-row lg:items-end lg:gap-4">
        <ol className="grid min-w-0 flex-1 grid-cols-4 gap-x-1 gap-y-3 lg:grid-cols-[repeat(var(--n),minmax(0,1fr))] lg:gap-y-1"
          style={{ "--n": strip.length } as CSSProperties}
          aria-label="Pipeline stages">
          {strip.map((s) => {
            const st = STATUS[s.status];
            const quiet = s.status === "pending" || s.status === "not_run";
            const tip = [st.label, s.ms != null ? fmtStageMs(s.ms) : null, stageDetail(s) || null].filter(Boolean).join(", ");
            return (
              <li key={s.stage} title={tip} className="min-w-0">
                <span className={cn("block h-1.5 rounded-full", st.dot.replace("animate-pulse", ""), s.status === "running" && "animate-pulse")}
                  role="img" aria-label={st.label} />
                <span className={cn("mt-1.5 block text-center text-sm leading-[18px]",
                  s.status === "blocked" ? "font-semibold text-bad" : s.status === "error" ? "font-semibold text-ink"
                    : quiet ? "text-ink-3" : "text-ink-2")}>
                  {stageLabel(s.stage).replace("-", "\u2011")}
                </span>
              </li>
            );
          })}
        </ol>
        <button onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="trace-details"
          className="inline-flex h-11 shrink-0 items-center gap-1 self-start rounded px-2 text-sm font-medium lg:h-8 text-accent hover:bg-accent-weak">
          {open ? "Hide timings" : "Timings"}
          <ChevronDown aria-hidden size={16} className={cn("transition-transform", open && "rotate-180")} />
        </button>
      </div>
      {open && (
        <div id="trace-details" className="mt-4">
          <LatencyBar stages={stages} total={totalMs} />
        </div>
      )}
      {open && (
        <div className="mt-5 overflow-x-auto">
        <table className="w-full min-w-[560px] table-fixed border-collapse text-cell tnum">
          <colgroup><col className="w-28" /><col className="w-28" /><col className="w-24" /><col /></colgroup>
          <thead>
            <tr className="text-left text-sm text-ink-2">
              <th className="h-10 border-b border-line font-medium">stage</th>
              <th className="border-b border-line font-medium">status</th>
              <th className="border-b border-line pr-4 text-right font-medium">ms</th>
              <th className="border-b border-line font-medium">decision</th>
            </tr>
          </thead>
          <tbody>
            {stages.map((s) => (
              <tr key={s.stage} className={cn("h-11 border-b border-line last:border-b-0",
                s.status === "running" && "bg-accent-weak", (s.status === "pending" || s.status === "not_run") && "text-ink-3")}>
                <td className="font-medium">{s.stage}</td>
                <td><Badge tone={STATUS[s.status].tone}>{STATUS[s.status].label}</Badge></td>
                <td className="pr-4 text-right font-mono text-sm">{s.ms == null ? "" : s.ms.toFixed(1)}</td>
                <td className="py-2 text-ink-2">{stageDetail(s)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}
    </section>
  );
}
