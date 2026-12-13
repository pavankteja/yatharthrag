import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { clearToken, getHealth, login, StaleLoginError } from "./api";
import { AppShell, type View } from "./components/AppShell";
import { TooltipProvider } from "./components/ui/tooltip";
import { useAsync } from "./lib/useAsync";
import { Ask } from "./screens/Ask";
import { SourcesAudit } from "./screens/SourcesAudit";
import type { ModelChoice, Role } from "./types";

// The Evaluation view carries the chart library; load it on first visit.
const Evaluation = lazy(() => import("./screens/Evaluation").then((m) => ({ default: m.Evaluation })));

interface AuthState {
  /** Increments on every role switch: views are keyed by it, so nothing from the previous role survives. */
  session: number;
  /** True only once the login for this session succeeded with the requested role. */
  ready: boolean;
}

export function App() {
  const [view, setView] = useState<View>("ask");
  const [role, setRole] = useState<Role>("staff");
  const [model, setModel] = useState<ModelChoice>("hosted");
  const [auth, setAuth] = useState<AuthState>({ session: 0, ready: false });
  const [authError, setAuthError] = useState<string | null>(null);
  const health = useAsync(getHealth, []);

  const authenticate = useCallback((r: Role) => {
    // Synchronously drop the old token and unmount every role-scoped view before the new login starts.
    clearToken();
    setAuthError(null);
    setAuth((a) => ({ session: a.session + 1, ready: false }));
    login(r).then(
      () => setAuth((a) => ({ ...a, ready: true })),
      (e: Error) => { if (!(e instanceof StaleLoginError)) setAuthError(e.message); },
    );
  }, []);

  useEffect(() => { authenticate("staff"); }, [authenticate]);

  const switchRole = (r: Role) => { setRole(r); authenticate(r); };

  return (
    <TooltipProvider>
      <AppShell view={view} onView={setView} role={role} onRole={switchRole} model={model} onModel={setModel}
        health={health} authError={authError} onRetryAuth={() => authenticate(role)}>
        {auth.ready && (
          <>
            <div className={view === "ask" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
              <Ask key={auth.session} role={role} model={model} health={health.data} onOpenEval={() => setView("eval")} />
            </div>
            {view === "eval" && <Suspense fallback={null}><Evaluation key={auth.session} session={auth.session} role={role} /></Suspense>}
            {view === "sources" && <SourcesAudit key={auth.session} session={auth.session} />}
          </>
        )}
      </AppShell>
    </TooltipProvider>
  );
}
