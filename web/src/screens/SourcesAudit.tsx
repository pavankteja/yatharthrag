import { getAudit, getSources } from "@/api";
import { AuditLog } from "@/components/AuditLog";
import { CorpusTable } from "@/components/CorpusTable";
import { Panel } from "@/components/Panel";
import { EmptyState, ErrorState, SkeletonRows } from "@/components/StateViews";
import { useAsync } from "@/lib/useAsync";

export function SourcesAudit({ session }: { session: number }) {
  const sources = useAsync(getSources, [session]);
  const audit = useAsync(() => getAudit(200), [session]);
  return (
    <div className="relative min-h-0 flex-1 overflow-auto">
      <div className="mx-auto max-w-[1600px] space-y-4 px-4 pb-10 pt-4 md:px-6 md:pt-6">
        <h1 className="sr-only">Sources & Audit</h1>
        {sources.error ? <ErrorState what="Sources (GET /v1/sources)" message={sources.error.message} onRetry={sources.reload} />
          : sources.data ? <CorpusTable docs={sources.data} />
            : <Panel title="Corpus" flush><SkeletonRows rows={8} cols={6} /></Panel>}
        {audit.error?.status === 403
          ? <Panel title="Audit log" flush><EmptyState>Staff and compliance only.</EmptyState></Panel>
          : audit.error ? <ErrorState what="Audit log (GET /v1/audit)" message={audit.error.message} onRetry={audit.reload} />
            : audit.data ? (audit.data.length ? <AuditLog rows={audit.data} /> : <Panel title="Audit log" flush><EmptyState>No requests yet.</EmptyState></Panel>)
              : <Panel title="Audit log" flush><SkeletonRows rows={8} cols={8} /></Panel>}
      </div>
    </div>
  );
}
