import type { ReactNode } from "react";
import { docOfChunk, fmtMs, fmtTime } from "@/lib/format";
import { OUTCOME_META, REFUSAL_TEXT, auditOutcome } from "@/lib/outcome";
import type { AuditRow } from "@/types";
import { StageMsChart } from "./StageMsChart";
import { Badge } from "./ui/badge";

export function Field({ k, children }: { k: string; children: ReactNode }) {
  return (
    <>
      <dt className="border-b border-line py-2.5 text-sm text-ink-2">{k}</dt>
      <dd className="min-w-0 break-words border-b border-line py-2.5 text-cell text-ink">{children}</dd>
    </>
  );
}

/** The full content of one audit row: shared by the Ask view's audit tab and the audit-log side sheet. */
export function AuditFields({ row }: { row: AuditRow }) {
  const o = auditOutcome(row);
  const docs = [...new Set(row.chunk_ids.map(docOfChunk))];
  return (
    <div className="space-y-6">
      <dl className="grid grid-cols-[104px_1fr] md:grid-cols-[160px_1fr] gap-x-4 tnum">
        <Field k="Time">{fmtTime(row.ts)}</Field>
        <Field k="Request id"><code className="font-mono text-sm break-all">{row.request_id}</code></Field>
        <Field k="Role">{row.role}</Field>
        <Field k="Outcome"><Badge tone={OUTCOME_META[o].tone}>{OUTCOME_META[o].label}</Badge></Field>
        {row.block_rule && <Field k="Block rule"><code className="font-mono text-sm break-all">{row.block_rule}</code></Field>}
        {row.refusal_reason && <Field k="Refusal reason">{REFUSAL_TEXT[row.refusal_reason] ?? row.refusal_reason}</Field>}
        {row.error && <Field k="Error"><code className="font-mono text-sm break-all">{row.error}</code></Field>}
        <Field k="Model"><span className="font-mono text-sm break-all">{row.model ?? "not called"}</span></Field>
        <Field k="Latency">{fmtMs(row.latency_ms)}</Field>
        <Field k="Question SHA-256"><code className="font-mono text-sm break-all">{row.question_sha256}</code></Field>
        <Field k="PII masked">{row.pii_types.length ? row.pii_types.join(", ") : "none"}</Field>
        <Field k="Intent">{row.intent}</Field>
        <Field k="Documents">{docs.length ? docs.join(", ") : "none"}</Field>
        <Field k="Chunks"><span className="font-mono text-sm">{row.chunk_ids.join(", ") || "none"}</span></Field>
      </dl>
      <div>
        <h3 className="mb-3 text-base font-semibold text-ink">Stage timings</h3>
        <StageMsChart stageMs={row.stage_ms} />
      </div>
    </div>
  );
}
