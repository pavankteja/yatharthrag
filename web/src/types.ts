// Shapes of the YatharthRAG API (/v1). See api/*.py.

export type Role = "staff" | "compliance" | "customer";
export type ModelChoice = "hosted" | "local";
export type StageStatus = "pending" | "running" | "done" | "blocked" | "skipped" | "error" | "not_run";

export interface StageEvent {
  stage: string;
  status: Exclude<StageStatus, "pending" | "not_run">;
  ms: number | null;
  detail: Record<string, unknown>;
}

export interface SourceRef {
  label: string;
  chunk_id: string;
  doc_id: string;
  page: number;
}

export type BBox = [number, number, number, number];

export interface Citation {
  chunk_id: string;
  doc_id: string;
  title: string;
  page: number;
  para?: string | null;
  score?: number | null;
  bboxes?: BBox[];
  quote?: string;
}

export interface Retrieved {
  chunk_id: string;
  doc_id?: string;
  label?: string;
  rerank_score: number | null;
  bm25_rank: number | null;
  dense_rank: number | null;
}

export interface TraceRow {
  stage: string;
  status: StageEvent["status"];
  ms: number | null;
  detail: Record<string, unknown>;
}

export interface AskResponse {
  request_id: string;
  masked_question: string;
  pii_found: { type: string; span?: [number, number] }[];
  blocked: boolean;
  block_reason: string | null;
  intent: string;
  refused: boolean;
  refusal_reason: string | null;
  answer: string;
  citations: Citation[];
  retrieved: Retrieved[];
  trace: TraceRow[];
  model: string | null;
  latency_ms: number;
}

export interface StreamError {
  backend: string | null;
  message: string;
}

export interface Health {
  status: string;
  index_docs: number;
  index_chunks: number;
  device?: string;
  models: { answer: string; judge: string; local: string | null };
}

export interface SourceDoc {
  doc_id: string;
  title: string;
  collection: "regulatory" | "public" | string;
  version_date: string | null;
  pages: number;
  chunks: number;
  url: string | null;
  sha256?: string | null;
  fetched?: string | null;
}

export interface ChunkDetail {
  chunk_id: string;
  text: string;
  doc_id: string;
  title: string;
  collection: string;
  page_start: number;
  page_end: number;
  para_ids: string[];
  label: string;
}

export interface AuditRow {
  ts: number;
  request_id: string;
  role: string;
  question_sha256: string;
  intent: string;
  chunk_ids: string[];
  blocked: number | boolean;
  block_rule: string | null;
  refused: number | boolean;
  refusal_reason: string | null;
  model: string | null;
  latency_ms: number;
  stage_ms: Record<string, number>;
  pii_types: string[];
  error: string | null;
}

export interface RetrievalScores {
  "hit@5": number;
  "mrr@10": number;
  "all_gold@5"?: number;
  n: number;
  ms_per_query?: number;
  n_chunks?: number;
  items_without_gold_chunk?: string[];
}

export interface EvalQuestion {
  id: string;
  type: "answerable" | "unanswerable" | "injection" | string;
  persona: string;
  refused?: boolean;
  blocked?: boolean;
  refusal_reason?: string | null;
  hit_rank: number | null;
  citations?: { doc_id: string; page: number; para: string; chunk_id: string }[];
  cited_gold?: boolean | null;
  faithfulness?: { claims: number; supported: number; rationale?: string } | null;
  correctness?: "correct" | "partial" | "wrong" | string | null;
  latency_ms?: number | null;
  error?: string | null;
  answer?: string;
  judge_error?: string | null;
  top_rerank?: number | null;
  // Joined from eval/golden.jsonl by GET /v1/eval/latest at serve time.
  question?: string;
  reference?: string;
  gold?: { doc_id: string; page: number; para?: string; quote?: string }[];
  tags?: string[];
  judge_rationale?: string;
}

export interface EvalReport {
  run_at: string;
  git_commit: string;
  set: string;
  tau: number;
  n: number;
  chunk_tokens?: number;
  mode: string;
  model: string | null;
  judge_model: string | null;
  ablation: Record<string, RetrievalScores>;
  chunk_ablation: Record<string, RetrievalScores>;
  metrics: Record<string, number>;
  per_persona: Record<string, Record<string, number>>;
  per_question: EvalQuestion[];
  caveats?: string[];
}
