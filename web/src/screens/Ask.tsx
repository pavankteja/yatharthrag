import { MessageSquareText } from "lucide-react";
import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { askStream, getEvalLatest, getSources } from "@/api";
import { AnswerView } from "@/components/AnswerView";
import { AskIntro } from "@/components/AskIntro";
import { AuditRecord } from "@/components/AuditRecord";
import { ChatRail, type Chat } from "@/components/ChatRail";
import { EvidenceTable } from "@/components/EvidenceTable";
import { PipelineTrace } from "@/components/PipelineTrace";
import { QuestionBox } from "@/components/QuestionBox";
import { SourceViewer, type SourceTarget } from "@/components/SourceViewer";
import { Sheet } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { askReducer, initialAskState, type AskState } from "@/lib/askState";
import { useAsync } from "@/lib/useAsync";
import type { Health, ModelChoice, Retrieved, Role, SourceDoc } from "@/types";

type RightTab = "source" | "evidence" | "audit";

export function Ask({ role, model, health, onOpenEval }: {
  role: Role; model: ModelChoice; health: Health | null; onOpenEval: () => void;
}) {
  const [state, dispatch] = useReducer(askReducer, initialAskState);
  const [question, setQuestion] = useState("");
  const [tab, setTab] = useState<RightTab>("source");
  const [citeIdx, setCiteIdx] = useState(0);
  const [passage, setPassage] = useState<Retrieved | null>(null);
  const abort = useRef<AbortController | null>(null);
  // Every question asked this session (in memory only: a role switch remounts Ask and clears them).
  const [chats, setChats] = useState<Chat[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const sourcesBox = useRef<HTMLDivElement>(null);
  const [chatsOpen, setChatsOpen] = useState(false);
  const sources = useAsync(getSources, [role]);
  // The proof figures on the intro. Customers cannot read the eval report (403): the intro then omits them.
  const report = useAsync(getEvalLatest, [role]);
  const docs = useMemo(() => Object.fromEntries((sources.data ?? []).map((d) => [d.doc_id, d])) as Record<string, SourceDoc>,
    [sources.data]);

  const run = (q: string) => {
    leave();
    const ctl = new AbortController();
    abort.current = ctl;
    setPassage(null);
    setCiteIdx(0);
    setTab("source");
    const id = crypto.randomUUID();
    setActiveId(id);
    setChats((cs) => [...cs, { id, at: Date.now(), state: { ...initialAskState, phase: "streaming", question: q } }]);
    dispatch({ type: "start", question: q });
    askStream(q, model, {
      onStage: (e) => dispatch({ type: "stage", e }),
      onSources: (s) => dispatch({ type: "sources", sources: s }),
      onToken: (text) => dispatch({ type: "token", text }),
      onDone: (r) => {
        dispatch({ type: "done", r });
        // A refusal is explained by the evidence; a block has no evidence, so its record is the audit row.
        if (r.refused) setTab("evidence");
        else if (r.blocked) setTab("audit");
      },
      onError: (e) => dispatch({ type: "error", e }),
    }, ctl.signal);
  };

  useEffect(() => () => abort.current?.abort(), []);

  // Keep the active chat's entry in step with the live state.
  useEffect(() => {
    if (activeId) setChats((cs) => cs.map((c) => (c.id === activeId && c.state !== state ? { ...c, state } : c)));
  }, [state, activeId]);

  /** Leave the current chat: a run still streaming is stopped and recorded as such. */
  const leave = () => {
    if (state.phase === "streaming") {
      abort.current?.abort();
      const stopped = askReducer(state, { type: "error", e: { backend: null, message: "Stopped: you switched chats" } });
      setChats((cs) => cs.map((c) => (c.id === activeId ? { ...c, state: stopped } : c)));
    }
    setPassage(null);
    setCiteIdx(0);
  };
  const openChat = (id: string) => {
    if (id === activeId) return;
    const c = chats.find((x) => x.id === id);
    if (!c) return;
    leave();
    setActiveId(id);
    const saved: AskState = c.state;
    dispatch({ type: "restore", state: saved });
    setQuestion(saved.question);
    setTab(saved.final?.refused ? "evidence" : saved.final?.blocked ? "audit" : "source");
  };
  const goHome = () => { leave(); setActiveId(null); dispatch({ type: "reset" }); setQuestion(""); };

  // Ctrl/Cmd+K focuses the question.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); input.current?.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const r = state.final;
  const citations = r?.citations ?? [];
  const tau = useMemo(() => {
    const d = state.stages.find((s) => s.stage === "rerank")?.detail;
    return typeof d?.tau === "number" ? d.tau : null;
  }, [state.stages]);

  const target: SourceTarget | null = passage
    ? { kind: "passage", chunk_id: passage.chunk_id, doc_id: passage.doc_id ?? passage.chunk_id.replace(/-\d+$/, ""), score: passage.rerank_score }
    : citations[citeIdx]
      ? { kind: "citation", ...citations[citeIdx] }
      : null;

  // Below lg the sources sit under the answer: bring them into view when a citation or passage is picked.
  const showSources = () => {
    if (window.matchMedia("(min-width: 1024px)").matches) return;
    requestAnimationFrame(() => sourcesBox.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
  };
  const selectCitation = (i: number) => { setPassage(null); setCiteIdx(i); setTab("source"); showSources(); };
  const piiTypes = r ? [...new Set(r.pii_found.map((p) => p.type))]
    : ((state.stages.find((s) => s.stage === "pii")?.detail.found as string[] | undefined) ?? []);

  const questionBox = (
    <QuestionBox ref={input} value={question} onChange={setQuestion} onSubmit={run} busy={state.phase === "streaming"}
      piiTypes={piiTypes} maskedQuestion={r?.masked_question ?? null} />
  );

  const railActive = state.phase === "idle" ? null : activeId;
  const rail = chats.length > 0
    ? <div className="hidden xl:flex"><ChatRail chats={chats} activeId={railActive} onHome={goHome} onOpen={openChat} /></div>
    : null;
  const chatsBar = chats.length > 0 ? (
    <div className="flex shrink-0 items-center border-b border-line bg-surface px-3 py-1.5 xl:hidden">
      <button onClick={() => setChatsOpen(true)}
        className="inline-flex h-11 items-center gap-2 rounded-md px-3 text-base font-medium text-accent hover:bg-accent-weak">
        <MessageSquareText aria-hidden size={18} />Chats
        <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-subtle px-1.5 text-sm font-medium text-ink-2 ring-1 ring-line tnum">{chats.length}</span>
      </button>
    </div>
  ) : null;
  const drawer = chats.length > 0 ? (
    <Sheet open={chatsOpen} onOpenChange={setChatsOpen} title="Chats" side="left" bare>
      <ChatRail bare chats={chats} activeId={railActive}
        onHome={() => { setChatsOpen(false); goHome(); }} onOpen={(id) => { setChatsOpen(false); openChat(id); }} />
    </Sheet>
  ) : null;

  if (state.phase === "idle") {
    return (
      <div className="flex min-h-0 flex-1">
        {rail}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {chatsBar}
          <AskIntro health={health} report={report.data} questionBox={questionBox} busy={false}
            onAsk={(q) => { setQuestion(q); run(q); }} onOpenEval={onOpenEval} />
        </div>
        {drawer}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1">
    {rail}
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
    {chatsBar}
    <div className="relative min-h-0 flex-1 space-y-3 overflow-y-auto p-3 lg:grid lg:grid-cols-[48fr_52fr] lg:gap-4 lg:space-y-0 lg:overflow-visible lg:p-4">
      <div className="rounded-md border border-line bg-surface lg:min-h-0 lg:overflow-y-auto">
        <div className="border-b border-line">{questionBox}</div>
        <AnswerView key={r?.request_id ?? "pending"} state={state} selected={passage ? -1 : citeIdx} onCite={selectCitation}
          onShowEvidence={() => setTab("evidence")} onRetry={() => state.question && run(state.question)} />
        <PipelineTrace stages={state.stages} totalMs={r?.latency_ms ?? null} />
      </div>
      <Tabs ref={sourcesBox} value={tab} onValueChange={(v) => setTab(v as RightTab)}
        className="flex scroll-mt-3 flex-col overflow-hidden rounded-md border border-line bg-surface lg:min-h-0">
        <TabsList>
          <TabsTrigger value="source">Source{citations.length ? <Count n={citations.length} /> : null}</TabsTrigger>
          <TabsTrigger value="evidence">Evidence{r?.retrieved.length ? <Count n={r.retrieved.length} /> : null}</TabsTrigger>
          <TabsTrigger value="audit"><span className="md:hidden">Audit</span><span className="hidden md:inline">Audit record</span></TabsTrigger>
        </TabsList>
        <TabsContent value="source" className="flex flex-col"
          onKeyDown={(e) => {
            if (e.target instanceof HTMLTextAreaElement) return;
            if ((e.key === "ArrowRight" || e.key === "ArrowDown") && citeIdx < citations.length - 1) selectCitation(citeIdx + 1);
            if ((e.key === "ArrowLeft" || e.key === "ArrowUp") && citeIdx > 0) selectCitation(citeIdx - 1);
          }}>
          <SourceViewer target={target} position={citeIdx} count={citations.length} docs={docs}
            onStep={(d) => selectCitation(Math.min(citations.length - 1, Math.max(0, citeIdx + d)))} />
        </TabsContent>
        <TabsContent value="evidence" className="flex flex-col">
          <EvidenceTable retrieved={r?.retrieved ?? []} citations={citations} tau={tau} refused={!!r?.refused}
            selectedChunk={passage?.chunk_id ?? null} onSelect={(p) => { setPassage(p); setTab("source"); showSources(); }} />
        </TabsContent>
        <TabsContent value="audit" className="overflow-auto">
          <AuditRecord final={r} />
        </TabsContent>
      </Tabs>
    </div>
    </div>
    {drawer}
    </div>
  );
}

function Count({ n }: { n: number }) {
  return <span className="ml-2 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-subtle px-1.5 text-sm font-medium text-ink-2 ring-1 ring-line tnum">{n}</span>;
}
