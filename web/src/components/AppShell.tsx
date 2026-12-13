import type { ReactNode } from "react";
import { API_LABEL } from "@/api";
import type { AsyncState } from "@/lib/useAsync";
import { cn } from "@/lib/utils";
import type { Health, ModelChoice, Role } from "@/types";
import { ErrorState } from "./StateViews";
import { Select } from "./ui/select";
import { Tooltip } from "./ui/tooltip";

export type View = "ask" | "eval" | "sources";

const VIEWS: { id: View; label: string; short?: string }[] = [
  { id: "ask", label: "Ask" },
  { id: "eval", label: "Evaluation" },
  { id: "sources", label: "Sources & Audit", short: "Sources" },
];

export function AppShell({ view, onView, role, onRole, model, onModel, health, authError, onRetryAuth, children }: {
  view: View; onView: (v: View) => void; role: Role; onRole: (r: Role) => void;
  model: ModelChoice; onModel: (m: ModelChoice) => void; health: AsyncState<Health>;
  authError: string | null; onRetryAuth: () => void; children: ReactNode;
}) {
  const h = health.data;
  return (
    <div className="flex h-full flex-col">
      <header className="on-dark flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 bg-bar px-3 py-1.5 text-bar-text lg:h-14 lg:flex-nowrap lg:items-stretch lg:gap-x-3 lg:px-6 lg:py-0">
        <span className="order-1 flex h-11 items-center text-lg font-semibold tracking-tight lg:h-auto">YatharthRAG</span>
        <nav className="order-3 grid h-11 w-full grid-cols-3 items-stretch gap-1 lg:order-2 lg:mx-5 lg:flex lg:h-auto lg:w-auto" aria-label="Views">
          {VIEWS.map((v) => (
            <button key={v.id} onClick={() => onView(v.id)} aria-current={view === v.id ? "page" : undefined}
              className={cn("relative px-2 text-base transition-colors lg:px-4",
                view === v.id
                  ? "bg-bar-2 font-semibold text-bar-text after:absolute after:inset-x-0 after:bottom-0 after:h-[3px] after:bg-bar-text"
                  : "text-bar-text-2 hover:bg-[#16304f] hover:text-bar-text")}>
              {v.short ? <><span className="lg:hidden">{v.short}</span><span className="hidden lg:inline">{v.label}</span></> : v.label}
            </button>
          ))}
        </nav>
        <Select tone="dark" label="Model" value={model} onChange={onModel}
          className="order-4 min-w-0 flex-1 justify-between lg:order-3 lg:ml-auto lg:flex-none lg:self-center" options={[
            { value: "hosted", label: h ? `Hosted (${h.models.answer})` : "Hosted", short: "Hosted", hint: "Groq API" },
            ...(h?.models.local === null ? [] : [
              { value: "local" as const, label: h ? `Local (${h.models.local})` : "Local", short: "Local", hint: "Ollama on-prem, no data leaves the bank" }]),
          ]} />
        <Select tone="dark" label="Role" value={role} onChange={onRole}
          className="order-5 min-w-0 flex-1 justify-between lg:order-4 lg:flex-none lg:self-center" options={[
            { value: "staff", label: "Staff", hint: "regulatory + public sources" },
            { value: "compliance", label: "Compliance", hint: "regulatory + public sources" },
            { value: "customer", label: "Customer", hint: "public sources only" },
          ]} />
        <HealthDot health={health} />
      </header>
      {authError && (
        <div className="border-b border-line bg-surface px-4 py-3 md:px-6">
          <ErrorState what={`Sign-in as ${role} failed`} message={authError} onRetry={onRetryAuth} />
        </div>
      )}
      <main className="flex min-h-0 flex-1 flex-col">{children}</main>
    </div>
  );
}

function HealthDot({ health }: { health: AsyncState<Health> }) {
  const h = health.data;
  const ok = h?.status === "ok";
  const color = health.loading ? "bg-bar-text-2" : ok ? "bg-[#4cc57a]" : "bg-[#f0a43a]";
  const content = h ? (
    <dl className="grid grid-cols-[auto_auto] gap-x-4 gap-y-1 tnum">
      <dt className="text-ink-3">API</dt><dd>{API_LABEL}</dd>
      <dt className="text-ink-3">Documents</dt><dd>{h.index_docs}</dd>
      <dt className="text-ink-3">Chunks</dt><dd>{h.index_chunks}</dd>
      <dt className="text-ink-3">Device</dt><dd>{h.device ?? "–"}</dd>
      <dt className="text-ink-3">Answer model</dt><dd className="font-mono">{h.models.answer}</dd>
      <dt className="text-ink-3">Judge model</dt><dd className="font-mono">{h.models.judge}</dd>
      <dt className="text-ink-3">Local model</dt><dd className="font-mono">{h.models.local ?? "off"}</dd>
    </dl>
  ) : (
    <span>{health.error ? `API unreachable at ${API_LABEL}. ${health.error.message}` : "Checking API health"}</span>
  );
  return (
    <Tooltip content={content}>
      <button onClick={health.reload} aria-label="API health"
        className="order-2 ml-auto flex h-11 items-center gap-2 rounded border border-bar-line px-3 text-sm text-bar-text hover:border-bar-text-2 lg:order-5 lg:ml-0 lg:h-9 lg:self-center">
        <span className={cn("size-2.5 rounded-full", color)} />
        {health.loading ? "API" : ok ? "API ok" : "API down"}
      </button>
    </Tooltip>
  );
}
