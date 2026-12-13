// Thin client for the YatharthRAG API. The JWT lives only in memory (module scope), never in storage.
import { SSEParser } from "./sse";
import type {
  AskResponse, AuditRow, ChunkDetail, EvalReport, Health, ModelChoice, Role, SourceDoc, SourceRef,
  StageEvent, StreamError,
} from "./types";

// VITE_API_BASE="" (docker compose) means same origin; unset means the local dev API.
export const API_BASE: string = (import.meta.env.VITE_API_BASE as string | undefined) ?? "http://localhost:8765";

// DEMO-ONLY credentials for the seeded demo users (data/users.json). Override with VITE_DEMO_* (web/.env.example).
// Real deployments sign in through the bank's identity provider; these values are never used outside the demo.
const env = import.meta.env as Record<string, string | undefined>;
const DEMO_USERS: Record<Role, { username: string; password: string }> = {
  staff: { username: env.VITE_DEMO_STAFF_USER ?? "staff", password: env.VITE_DEMO_STAFF_PASSWORD ?? "staff-demo" },
  compliance: { username: env.VITE_DEMO_COMPLIANCE_USER ?? "compliance", password: env.VITE_DEMO_COMPLIANCE_PASSWORD ?? "compliance-demo" },
  customer: { username: env.VITE_DEMO_CUSTOMER_USER ?? "customer", password: env.VITE_DEMO_CUSTOMER_PASSWORD ?? "customer-demo" },
};

let token: string | null = null;
let loginSeq = 0;

/** Drop the current token and invalidate any login still in flight. */
export function clearToken(): void {
  token = null;
  loginSeq++;
}

export const API_LABEL = API_BASE || "this origin";
export const hasToken = () => token !== null;

/** Thrown when a newer login (role switch) superseded this one; callers ignore it. */
export class StaleLoginError extends Error {
  constructor() { super("superseded by a newer sign-in"); }
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Sign in as the demo user for `role`. The previous token is dropped first and is never kept on failure;
 *  only the most recent call may set the token, and only if the server confirms the requested role. */
export async function login(role: Role): Promise<Role> {
  clearToken();
  const seq = loginSeq;
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/v1/auth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(DEMO_USERS[role]),
    });
  } catch {
    if (seq !== loginSeq) throw new StaleLoginError();
    throw new ApiError(0, `YatharthRAG API unreachable at ${API_LABEL}`);
  }
  if (seq !== loginSeq) throw new StaleLoginError();
  if (!res.ok) throw new ApiError(res.status, await errorText(res));
  const body = (await res.json()) as { access_token: string; role: Role };
  if (seq !== loginSeq) throw new StaleLoginError();
  if (body.role !== role) throw new ApiError(0, `signed in as role '${body.role}', expected '${role}'`);
  token = body.access_token;
  return body.role;
}

function authHeaders(): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function errorText(res: Response): Promise<string> {
  try {
    const j = await res.json();
    const d = j?.detail;
    if (typeof d === "string") return d;
    if (d?.message) return `${d.backend ?? "backend"}: ${d.message}`;
    return JSON.stringify(d ?? j);
  } catch {
    return res.statusText || `HTTP ${res.status}`;
  }
}

async function getJSON<T>(path: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, { headers: authHeaders() });
  } catch {
    throw new ApiError(0, `YatharthRAG API unreachable at ${API_LABEL}`);
  }
  if (!res.ok) throw new ApiError(res.status, await errorText(res));
  return (await res.json()) as T;
}

export const getHealth = () => getJSON<Health>("/v1/health");
export const getSources = () => getJSON<SourceDoc[]>("/v1/sources");
export const getChunk = (id: string) => getJSON<ChunkDetail>(`/v1/chunks/${encodeURIComponent(id)}`);
export const getEvalLatest = () => getJSON<EvalReport>("/v1/eval/latest");
export const getEvalRetrieval = () => getJSON<EvalReport>("/v1/eval/retrieval");
export const getEvalCaveats = () => getJSON<{ caveats: string[]; run_at?: string; git_commit?: string }>("/v1/eval/caveats");
export const getAudit = (limit = 200) => getJSON<AuditRow[]>(`/v1/audit?limit=${limit}`);

/** The page PNG as an object URL. Tries the paragraph highlight first and falls back to the whole chunk. */
export async function getPagePng(docId: string, page: number, chunkId?: string, para?: string | null): Promise<string> {
  const base = `${API_BASE}/v1/sources/${encodeURIComponent(docId)}/pages/${page}.png`;
  const attempts: string[] = [];
  const q = new URLSearchParams();
  if (chunkId) q.set("chunk_id", chunkId);
  if (chunkId && para && para !== "-") {
    const qp = new URLSearchParams(q);
    qp.set("para", para);
    attempts.push(`${base}?${qp}`);
  }
  attempts.push(chunkId ? `${base}?${q}` : base);
  let last: ApiError | null = null;
  for (const url of attempts) {
    const res = await fetch(url, { headers: authHeaders() });
    if (res.ok) return URL.createObjectURL(await res.blob());
    last = new ApiError(res.status, await errorText(res));
  }
  throw last ?? new ApiError(404, "no page image");
}

export interface AskHandlers {
  onStage(e: StageEvent): void;
  onSources(s: Record<string, SourceRef>): void;
  onToken(text: string): void;
  onDone(r: AskResponse): void;
  onError(e: StreamError): void;
}

/** Route one parsed SSE message to the handlers. Exported for tests. */
export function dispatchSSE(event: string, data: string, h: AskHandlers): void {
  const payload = JSON.parse(data);
  switch (event) {
    case "stage": h.onStage(payload as StageEvent); break;
    case "sources": h.onSources((payload as { sources: Record<string, SourceRef> }).sources); break;
    case "token": h.onToken((payload as { text: string }).text); break;
    case "done": h.onDone(payload as AskResponse); break;
    case "error": h.onError(payload as StreamError); break;
  }
}

/** Wrap handlers so that nothing reaches them once `signal` is aborted (a newer request owns the state). */
export function guardHandlers(h: AskHandlers, signal?: AbortSignal): AskHandlers {
  const live = () => !signal?.aborted;
  return {
    onStage: (e) => { if (live()) h.onStage(e); },
    onSources: (s) => { if (live()) h.onSources(s); },
    onToken: (t) => { if (live()) h.onToken(t); },
    onDone: (r) => { if (live()) h.onDone(r); },
    onError: (e) => { if (live()) h.onError(e); },
  };
}

export async function askStream(question: string, model: ModelChoice, handlers: AskHandlers, signal?: AbortSignal) {
  const h = guardHandlers(handlers, signal);
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/v1/ask/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "text/event-stream", ...authHeaders() },
      body: JSON.stringify({ question, model }),
      signal,
    });
  } catch (e) {
    if ((e as Error).name === "AbortError") return;
    h.onError({ backend: "api", message: `YatharthRAG API unreachable at ${API_LABEL}` });
    return;
  }
  if (signal?.aborted) return;
  if (!res.ok || !res.body) {
    h.onError({ backend: res.status === 429 ? "rate limit" : "api", message: await errorText(res) });
    return;
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  const parser = new SSEParser();
  let finished = false;
  const handle = (msgs: { event: string; data: string }[]) => {
    for (const m of msgs) {
      if (m.event === "done" || m.event === "error") finished = true;
      dispatchSSE(m.event, m.data, h);
    }
  };
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (signal?.aborted) { void reader.cancel().catch(() => undefined); return; }
      if (done) break;
      handle(parser.feed(value));
    }
    handle(parser.end());
  } catch (e) {
    if ((e as Error).name === "AbortError") return;
    if (!finished) h.onError({ backend: "api", message: "stream interrupted" });
    return;
  }
  if (!finished) h.onError({ backend: "api", message: "stream ended without a result" });
}
