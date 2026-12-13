import { useMemo, useState } from "react";
import { docOfChunk, fmtMs, fmtTime, percentile, shortHash } from "@/lib/format";
import { auditOutcome, LIGHT_FILL, OUTCOME_META, OUTCOME_ORDER, REFUSAL_TEXT, type Outcome } from "@/lib/outcome";
import { cn } from "@/lib/utils";
import type { AuditRow } from "@/types";
import { AuditFields } from "./AuditFields";
import { LegendItem, Panel } from "./Panel";
import { Badge } from "./ui/badge";
import { Select } from "./ui/select";
import { Sheet } from "./ui/sheet";
import { Table, Td, Th } from "./ui/table";
import { Tooltip } from "./ui/tooltip";

const FSEL = "h-11 w-full justify-start md:h-9 md:w-auto [&>svg:last-child]:ml-auto";

const reasonOf = (r: AuditRow) =>
  r.block_rule ? `rule ${r.block_rule}` : r.refusal_reason ? REFUSAL_TEXT[r.refusal_reason] ?? r.refusal_reason : r.error ?? "";

export function AuditLog({ rows }: { rows: AuditRow[] }) {
  const [role, setRole] = useState("all");
  const [outcome, setOutcome] = useState("all");
  const [model, setModel] = useState("all");
  const [open, setOpen] = useState<AuditRow | null>(null);

  const visible = useMemo(() => rows.filter((r) =>
    (role === "all" || r.role === role) && (outcome === "all" || auditOutcome(r) === outcome) &&
    (model === "all" || (r.model ?? "none") === model)), [rows, role, outcome, model]);

  const counts = OUTCOME_ORDER.map((o) => ({ o, c: visible.filter((r) => auditOutcome(r) === o).length })).filter((x) => x.c);
  const lat = visible.map((r) => r.latency_ms);
  const opts = (vals: string[]) => [{ value: "all", label: "All" }, ...[...new Set(vals)].sort().map((v) => ({ value: v, label: v }))];

  return (
    <Panel title="Audit log" flush question="Every request. Click a row to see its full record."
      info="Trace any past request. Questions are stored only as SHA-256 hashes of the masked text, never in clear.">
      <div className="grid grid-cols-1 items-end gap-5 border-t border-line px-6 py-5 md:grid-cols-[1fr_auto] md:gap-10">
        <div className="min-w-0">
          <div className="mb-2 text-sm text-ink-2 tnum">Outcomes of {visible.length} requests</div>
          <div className="flex h-7 w-full overflow-hidden rounded-sm bg-subtle">
            {counts.map(({ o, c }) => (
              <Tooltip key={o} content={`${OUTCOME_META[o as Outcome].label}: ${c} of ${visible.length}`} side="top">
                <div style={{ width: `${(c / visible.length) * 100}%`, background: OUTCOME_META[o].color }}
                  className={cn("flex h-full min-w-7 items-center justify-center border-r-2 border-surface text-sm font-semibold last:border-r-0 tnum", LIGHT_FILL.has(o) ? "text-ink" : "text-white")}>{c}</div>
              </Tooltip>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1">{counts.map(({ o }) => <LegendItem key={o} color={OUTCOME_META[o].color} label={OUTCOME_META[o].label} />)}</div>
        </div>
        <dl className="flex gap-8 tnum md:gap-10">
          <div><dt className="text-sm text-ink-2">Latency p50</dt><dd className="text-2xl font-semibold text-ink">{fmtMs(percentile(lat, 50))}</dd></div>
          <div><dt className="text-sm text-ink-2">Latency p95</dt><dd className="text-2xl font-semibold text-ink">{fmtMs(percentile(lat, 95))}</dd></div>
        </dl>
      </div>
      <div className="flex flex-col gap-2 border-t border-line px-6 py-3 md:flex-row md:flex-wrap md:items-center md:gap-3">
        <Select className={FSEL} label="Role" value={role} onChange={setRole} options={opts(rows.map((r) => r.role))} />
        <Select className={FSEL} label="Outcome" value={outcome} onChange={setOutcome}
          options={[{ value: "all", label: "All" }, ...OUTCOME_ORDER.filter((o) => rows.some((r) => auditOutcome(r) === o)).map((o) => ({ value: o, label: OUTCOME_META[o].label }))]} />
        <Select className={FSEL} label="Model" value={model} onChange={setModel} options={opts(rows.map((r) => r.model ?? "none"))} />
        <span className="text-sm text-ink-2 tnum md:ml-auto">{visible.length} of {rows.length} shown</span>
      </div>
      <ul className="divide-y divide-line border-t border-line xl:hidden">
        {visible.map((r) => {
          const o = auditOutcome(r);
          const docs = [...new Set(r.chunk_ids.map(docOfChunk))];
          return (
            <li key={r.request_id + r.ts}>
              <button type="button" onClick={() => setOpen(r)} className="block min-h-11 w-full px-6 py-3 text-left">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-mono text-sm text-ink">{fmtTime(r.ts)}</span>
                  <Badge tone={OUTCOME_META[o].tone}>{OUTCOME_META[o].label}</Badge>
                </div>
                {reasonOf(r) && <p className="mt-1 text-cell text-ink-2">{reasonOf(r)}</p>}
                <dl className="mt-2 grid grid-cols-3 gap-x-3 text-sm tnum">
                  <div className="min-w-0"><dt className="text-ink-3">Role</dt><dd className="truncate text-ink">{r.role}</dd></div>
                  <div className="min-w-0"><dt className="text-ink-3">Request</dt><dd className="truncate font-mono text-ink">{shortHash(r.request_id, 8)}</dd></div>
                  <div className="min-w-0"><dt className="text-ink-3">Latency</dt><dd className="font-mono text-ink">{fmtMs(r.latency_ms)}</dd></div>
                </dl>
                <p className="mt-1 break-words font-mono text-sm text-ink-3">{r.model ?? "LLM not called"}{docs.length ? `, sources: ${docs.join(", ")}` : ""}</p>
              </button>
            </li>
          );
        })}
      </ul>
      {!visible.length && <p className="px-6 py-6 text-base text-ink-2 xl:hidden">No requests match these filters.</p>}
      <div className="hidden overflow-x-clip border-t border-line xl:block">
        <Table>
          <thead>
            <tr>
              {["time", "request id", "role", "outcome", "reason", "documents used", "model", "latency"].map((h) => (
                <Th key={h} className={cn(h === "latency" && "text-right")}>{h}</Th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => {
              const o = auditOutcome(r);
              const docs = [...new Set(r.chunk_ids.map(docOfChunk))];
              return (
                <tr key={r.request_id + r.ts} tabIndex={0} onClick={() => setOpen(r)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") setOpen(r);
                    if (e.key === "ArrowDown") { e.preventDefault(); (e.currentTarget.nextElementSibling as HTMLElement | null)?.focus(); }
                    if (e.key === "ArrowUp") { e.preventDefault(); (e.currentTarget.previousElementSibling as HTMLElement | null)?.focus(); }
                  }}
                  className="cursor-pointer hover:bg-subtle">
                  <Td className="whitespace-nowrap font-mono text-sm">{fmtTime(r.ts)}</Td>
                  <Td className="font-mono text-sm">{shortHash(r.request_id, 8)}</Td>
                  <Td>{r.role}</Td>
                  <Td><Badge tone={OUTCOME_META[o].tone}>{OUTCOME_META[o].label}</Badge></Td>
                  <Td className="max-w-52 truncate text-ink-2" title={reasonOf(r)}>{reasonOf(r)}</Td>
                  <Td className="max-w-64 truncate font-mono text-sm text-ink-2" title={docs.join(", ")}>{docs.join(", ") || "–"}</Td>
                  <Td className="whitespace-nowrap font-mono text-sm text-ink-2">{r.model ?? "not called"}</Td>
                  <Td className="whitespace-nowrap text-right font-mono text-sm">{fmtMs(r.latency_ms)}</Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
        {!visible.length && <p className="px-6 py-6 text-base text-ink-2">No requests match these filters.</p>}
      </div>
      <Sheet open={!!open} onOpenChange={(o) => !o && setOpen(null)} title="Audit record"
        description={open ? `request ${open.request_id}` : undefined}>
        {open && <AuditFields row={open} />}
      </Sheet>
    </Panel>
  );
}
