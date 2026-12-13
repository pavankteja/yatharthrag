import { RotateCw, ServerCrash } from "lucide-react";

// Shared loading / empty / error states. Skeleton rows instead of a spinner in the middle of nothing.
export function SkeletonRows({ rows = 6, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div className="w-full" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex h-11 items-center gap-4 border-b border-line px-4 md:px-6 last:border-b-0">
          {Array.from({ length: cols }).map((__, c) => (
            <div key={c} className="h-3 flex-1 animate-pulse rounded-sm bg-line" style={{ maxWidth: c === 0 ? "16rem" : undefined }} />
          ))}
        </div>
      ))}
    </div>
  );
}

export function ErrorState({ what, message, onRetry }: { what: string; message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex items-start justify-between gap-4 rounded-md border border-err/40 bg-subtle px-4 py-3">
      <div className="flex min-w-0 gap-3">
        <ServerCrash aria-hidden size={20} className="mt-0.5 shrink-0 text-err" />
        <div className="min-w-0">
          <div className="text-base font-medium text-ink">{what}</div>
          <div className="mt-0.5 break-words text-sm text-ink-2">{message}</div>
        </div>
      </div>
      {onRetry && (
        <button onClick={onRetry}
          className="inline-flex h-11 shrink-0 items-center gap-2 rounded border border-line-strong bg-surface px-3 text-sm md:h-9 font-medium text-ink hover:border-ink-3">
          <RotateCw aria-hidden size={16} />Retry
        </button>
      )}
    </div>
  );
}

export function EmptyState({ children }: { children: React.ReactNode }) {
  return <div className="max-w-[70ch] px-4 py-8 text-base md:px-6 text-ink-2">{children}</div>;
}
