import { Lock } from "lucide-react";
import { useEffect, useState } from "react";
import { getAudit } from "@/api";
import type { AskResponse, AuditRow } from "@/types";
import { AuditFields } from "./AuditFields";
import { EmptyState, ErrorState, SkeletonRows } from "./StateViews";

export function AuditRecord({ final }: { final: AskResponse | null }) {
  const [row, setRow] = useState<AuditRow | null>(null);
  const [err, setErr] = useState<{ status: number; message: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    setRow(null); setErr(null);
    if (!final) return;
    let live = true;
    setLoading(true);
    getAudit(50).then(
      (rows) => {
        if (!live) return;
        const r = rows.find((x) => x.request_id === final.request_id) ?? null;
        setRow(r);
        if (!r) setErr({ status: 404, message: "this request is not in the latest 50 audit rows" });
        setLoading(false);
      },
      (e: { status: number; message: string }) => { if (live) { setErr(e); setLoading(false); } },
    );
    return () => { live = false; };
  }, [final?.request_id, nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!final) return <EmptyState>Ask a question to see its audit row.</EmptyState>;
  return (
    <div className="h-full overflow-auto px-4 py-4 md:px-6 md:py-5">
      <p className="mb-4 inline-flex h-7 items-center gap-1.5 rounded border border-line-strong px-2 text-sm text-ink-2"><Lock aria-hidden size={14} />Question stored only as a SHA-256 hash</p>
      {loading && <SkeletonRows rows={8} cols={2} />}
      {row && <AuditFields row={row} />}
      {err && (err.status === 403
        ? <EmptyState>Staff and compliance only. Recorded as <code className="font-mono">{final.request_id}</code>.</EmptyState>
        : <ErrorState what="Audit log" message={err.message} onRetry={() => setNonce((n) => n + 1)} />)}
    </div>
  );
}
