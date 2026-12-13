import { fmtScore } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Citation, Retrieved } from "@/types";
import { InfoTip } from "./InfoTip";
import { EmptyState } from "./StateViews";
import { Badge } from "./ui/badge";
import { Table, Td, Th } from "./ui/table";

// Re-rank scores are sigmoid outputs that cluster near zero, so the bar uses a log scale over [1e-4, 1].
const LOG_MIN = -4;
const toX = (s: number) => Math.min(1, Math.max(0, (Math.log10(Math.max(s, 1e-6)) - LOG_MIN) / -LOG_MIN));

function ScoreBar({ score, tau }: { score: number | null; tau: number | null }) {
  if (score == null) return <span className="text-ink-3">–</span>;
  const above = tau == null || score >= tau;
  return (
    <div className="flex items-center gap-3">
      <span className="w-12 text-right font-mono text-sm">{fmtScore(score)}</span>
      <div className="relative h-2.5 w-14 rounded-sm @xl:w-24 bg-subtle ring-1 ring-line ring-inset">
        <div className={cn("h-full rounded-sm", above ? "bg-data" : "bg-warn")} style={{ width: `${toX(score) * 100}%` }} />
        {tau != null && <div className="absolute -top-1.5 h-5.5 w-0.5 bg-ink" style={{ left: `${toX(tau) * 100}%` }} title={`τ ${fmtScore(tau, 4)}`} />}
      </div>
    </div>
  );
}

const parseLabel = (label?: string) => {
  const m = label?.match(/¶([^\]]*?) p\.(\d+)/);
  return m ? `¶${m[1]} p.${m[2]}` : "–";
};

export function EvidenceTable({ retrieved, citations, tau, selectedChunk, onSelect, refused }: {
  retrieved: Retrieved[]; citations: Citation[]; tau: number | null; selectedChunk: string | null;
  onSelect: (r: Retrieved) => void; refused: boolean;
}) {
  if (!retrieved.length) return <EmptyState>No passages retrieved.</EmptyState>;
  const cited = new Set(citations.map((c) => c.chunk_id));
  return (
    <div className="@container flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3 text-sm text-ink-2 md:px-6">
        <span className="font-semibold text-ink">{refused ? "Closest passages (refused)" : "Passed to the model"}</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-6 rounded-sm bg-data" />re-rank score, log</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-3.5 w-0.5 bg-ink" />τ{tau != null ? ` ${fmtScore(tau, 4)}` : ""}</span>
        <span>tap a row for its page</span>
        <InfoTip label="About the evidence">The bar is the cross-encoder re-rank score on a log scale from 10⁻⁴ to 1. A passage below τ is not trusted: if the best one is below τ, the system refuses without asking the model.</InfoTip>
      </div>
      <div className="min-h-0 flex-1 overflow-auto border-t border-line">
        <Table>
          <thead>
            <tr>
              {["#", "document", "¶ / page", "re-rank vs τ", "cited", "BM25", "vector"].map((h) => (
                <Th key={h} className={cn("px-2", (h === "BM25" || h === "vector" || h === "#") && "text-right", (h === "BM25" || h === "vector") && "hidden @3xl:table-cell")}>{h}</Th>
              ))}
            </tr>
          </thead>
          <tbody>
            {retrieved.map((r, i) => (
              <tr key={r.chunk_id} tabIndex={0} onClick={() => onSelect(r)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") onSelect(r);
                  if (e.key === "ArrowDown") { e.preventDefault(); (e.currentTarget.nextElementSibling as HTMLElement | null)?.focus(); }
                  if (e.key === "ArrowUp") { e.preventDefault(); (e.currentTarget.previousElementSibling as HTMLElement | null)?.focus(); }
                }}
                className={cn("cursor-pointer hover:bg-subtle", selectedChunk === r.chunk_id && "bg-accent-weak hover:bg-accent-weak")}>
                <Td className="px-2 text-right text-ink-3">{i + 1}</Td>
                <Td className="px-2 max-w-28 truncate @2xl:max-w-44 font-mono text-sm" title={r.chunk_id}>{r.doc_id ?? r.chunk_id}</Td>
                <Td className="px-2 whitespace-nowrap font-mono text-sm">{parseLabel(r.label)}</Td>
                <Td className="px-2"><ScoreBar score={r.rerank_score} tau={tau} /></Td>
                <Td className="px-2">{cited.has(r.chunk_id) ? <Badge tone="green">yes</Badge> : <span className="text-ink-3">no</span>}</Td>
                <Td className="hidden px-2 text-right @3xl:table-cell">{r.bm25_rank ?? "–"}</Td>
                <Td className="hidden px-2 text-right @3xl:table-cell">{r.dense_rank ?? "–"}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
    </div>
  );
}
