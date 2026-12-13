import { CircleAlert, FileCheck2, House, LoaderCircle, ShieldX, TriangleAlert } from "lucide-react";
import type { AskState } from "@/lib/askState";
import { REFUSAL_TEXT } from "@/lib/outcome";
import { cn } from "@/lib/utils";

export interface Chat { id: string; at: number; state: AskState }

/** Left rail of the Ask view: back to the intro (examples and results) and every question asked this session. */
export function ChatRail({ chats, activeId, onHome, onOpen, bare }: {
  chats: Chat[]; activeId: string | null; onHome: () => void; onOpen: (id: string) => void;
  /** Inside the chats drawer: full width, no right border. */
  bare?: boolean;
}) {
  return (
    <nav aria-label="Chats" className={cn("flex shrink-0 flex-col bg-surface", bare ? "min-h-full w-full" : "w-72 border-r border-line")}>
      <div className="p-3">
        <button onClick={onHome} aria-current={activeId === null ? "page" : undefined}
          className={cn("flex h-11 w-full items-center gap-2.5 rounded-md px-3 text-base font-medium transition-colors",
            activeId === null ? "bg-accent-weak text-accent" : "text-ink hover:bg-subtle")}>
          <House aria-hidden size={18} />Examples &amp; results
        </button>
      </div>
      <div className="flex items-baseline justify-between border-t border-line px-4 pb-1 pt-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-3">Chats</h2>
        <span className="text-sm text-ink-3 tnum">{chats.length}</span>
      </div>
      <ol className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {chats.length === 0 && <li className="px-3 py-2 text-sm text-ink-3">None yet</li>}
        {[...chats].reverse().map((c) => {
          const o = chatOutcome(c.state);
          const Icon = o.icon;
          const active = c.id === activeId;
          return (
            <li key={c.id}>
              <button onClick={() => onOpen(c.id)} aria-current={active ? "page" : undefined}
                className={cn("mt-1 flex w-full gap-2.5 rounded-md px-3 py-2 text-left transition-colors",
                  active ? "bg-accent-weak ring-1 ring-accent/30" : "hover:bg-subtle")}>
                <Icon aria-hidden size={18} className={cn("mt-0.5 shrink-0", o.cls, o.spin && "animate-spin")} />
                <span className="min-w-0">
                  <span className="line-clamp-2 text-base leading-5 text-ink">{c.state.question}</span>
                  <span className={cn("mt-0.5 block truncate text-sm", o.cls)}>{o.label}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function chatOutcome(s: AskState): { label: string; icon: typeof House; cls: string; spin?: boolean } {
  if (s.phase === "streaming") return { label: "Running", icon: LoaderCircle, cls: "text-accent", spin: true };
  if (s.phase === "error" || !s.final) return { label: "Error", icon: TriangleAlert, cls: "text-err" };
  const r = s.final;
  if (r.blocked) return { label: "Blocked", icon: ShieldX, cls: "text-bad" };
  if (r.refused) return { label: `Refused: ${REFUSAL_TEXT[r.refusal_reason ?? ""] ?? r.refusal_reason}`, icon: CircleAlert, cls: "text-warn-dark" };
  const n = r.citations.length;
  return { label: `Answered, ${n} cite${n === 1 ? "" : "s"}`, icon: FileCheck2, cls: "text-ok" };
}
