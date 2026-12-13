import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Copy, Check, ExternalLink } from "lucide-react";
import { getChunk, getPagePng } from "@/api";
import { fmtScore } from "@/lib/format";
import type { BBox, ChunkDetail, SourceDoc } from "@/types";
import { EmptyState } from "./StateViews";

export interface SourceTarget {
  kind: "citation" | "passage";
  chunk_id: string;
  doc_id: string;
  title?: string;
  page?: number;
  para?: string | null;
  quote?: string;
  bboxes?: BBox[];
  score?: number | null;
}

export function SourceViewer({ target, position, count, onStep, docs }: {
  target: SourceTarget | null; position: number; count: number; onStep: (delta: number) => void;
  docs: Record<string, SourceDoc>;
}) {
  const [chunk, setChunk] = useState<ChunkDetail | null>(null);
  const [img, setImg] = useState<{ url: string; key: string } | null>(null);
  const [imgError, setImgError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);

  // Passages picked from the evidence table carry no page/quote: fetch the chunk for them.
  useEffect(() => {
    setChunk(null);
    if (!target || (target.page != null && target.quote)) return;
    let live = true;
    getChunk(target.chunk_id).then((c) => live && setChunk(c), () => undefined);
    return () => { live = false; };
  }, [target?.chunk_id, target?.page, target?.quote]); // eslint-disable-line react-hooks/exhaustive-deps

  const page = target?.page ?? chunk?.page_start;
  const key = target ? `${target.doc_id}|${page}|${target.chunk_id}|${target.para ?? ""}` : "";

  useEffect(() => {
    if (!target || page == null) return;
    let live = true;
    let url: string | null = null;
    setLoading(true);
    setImgError(null);
    getPagePng(target.doc_id, page, target.chunk_id, target.kind === "citation" ? target.para : null).then(
      (u) => { url = u; if (live) { setImg({ url: u, key }); setLoading(false); } else URL.revokeObjectURL(u); },
      (e: Error) => { if (live) { setImg(null); setImgError(e.message); setLoading(false); } },
    );
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const [copied, setCopied] = useState(false);
  useEffect(() => setCopied(false), [key]);

  if (!target) {
    return <EmptyState>Click a citation to see its page, paragraph highlighted.</EmptyState>;
  }

  const meta = docs[target.doc_id];
  const quote = target.quote || chunk?.text || "";
  const title = target.title ?? chunk?.title ?? meta?.title ?? target.doc_id;
  const noImage = imgError !== null;
  const copy = () => navigator.clipboard?.writeText(quote).then(() => setCopied(true), () => undefined);

  // Scroll the highlighted paragraph into view: bboxes are PDF points; the PNG is rendered at 2x.
  const onImgLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const el = e.currentTarget;
    const box = target.bboxes?.[0];
    if (!box || !scroller.current) return;
    const scale = el.clientWidth / el.naturalWidth;
    scroller.current.scrollTop = Math.max(0, box[1] * 2 * scale - 64);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-4 py-3 md:flex-nowrap md:gap-4 md:px-6 md:py-4">
        <div className="min-w-0 basis-full md:basis-auto">
          <h2 className="line-clamp-2 text-base md:line-clamp-none font-semibold text-ink" title={title}>{title}</h2>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-sm text-ink-2 tnum">
            <span className="font-mono">{target.doc_id}</span>
            {meta?.version_date && <span>version {meta.version_date}</span>}
            {page != null && <span>page {page}</span>}
            {target.para && target.para !== "-" && <span>¶ {target.para}</span>}
            {target.kind === "passage" && <span>retrieved passage (not cited)</span>}
            {target.score != null && <span>re-rank <span className="font-mono">{fmtScore(target.score)}</span></span>}
          </div>
        </div>
        {target.kind === "citation" && count > 0 && (
          <div className="flex shrink-0 items-center gap-1" role="group" aria-label="Citation stepper">
            <button onClick={() => onStep(-1)} disabled={position <= 0} aria-label="Previous citation"
              className="inline-flex size-11 items-center justify-center rounded border border-line-strong text-ink hover:border-ink-3 hover:bg-subtle disabled:opacity-40 md:size-9">
              <ChevronLeft aria-hidden size={18} />
            </button>
            <span className="min-w-14 text-center text-sm text-ink-2 tnum">{position + 1} of {count}</span>
            <button onClick={() => onStep(1)} disabled={position >= count - 1} aria-label="Next citation"
              className="inline-flex size-11 items-center justify-center rounded border border-line-strong text-ink hover:border-ink-3 hover:bg-subtle disabled:opacity-40 md:size-9">
              <ChevronRight aria-hidden size={18} />
            </button>
          </div>
        )}
      </div>
      <div ref={scroller} className="max-h-[75vh] min-h-0 flex-1 overflow-auto bg-bg px-2 py-3 md:px-6 md:py-4 lg:max-h-none">
        {loading && !img && <div className="aspect-[1/1.3] w-full animate-pulse rounded-sm bg-line" />}
        {img && !noImage && (
          <img src={img.url} onLoad={onImgLoad} alt={`${title}, page ${page}, cited paragraph highlighted`}
            className="mx-auto w-full max-w-[900px] border border-line bg-white shadow-[0_1px_3px_rgba(16,35,63,.08)]" />
        )}
        {noImage && (
          <div className="rounded-md border border-line bg-surface px-4 py-4 md:px-6 md:py-5">
            <p className="mb-2 text-sm text-ink-3">HTML source, so there is no page image</p>
            <p className="max-w-[72ch] select-text whitespace-pre-wrap text-reading text-ink">{quote || "Loading source text…"}</p>
            {meta?.url && (
              <a href={meta.url} target="_blank" rel="noreferrer" className="mt-3 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-accent underline md:min-h-0">
                Open the official page<ExternalLink aria-hidden size={14} />
              </a>
            )}
          </div>
        )}
      </div>
      {!noImage && quote && (
        <div className="max-h-48 shrink-0 overflow-auto border-t border-line px-4 pb-4 pt-3 md:px-6">
          <div className="mb-1.5 flex items-center justify-between gap-4">
            <h3 className="text-sm font-medium text-ink-2">{target.kind === "citation" ? "Cited text" : "Passage text"}</h3>
            <button onClick={copy} className="inline-flex h-11 items-center gap-1.5 rounded px-2 text-sm text-accent hover:bg-accent-weak md:h-8">
              {copied ? <Check aria-hidden size={16} /> : <Copy aria-hidden size={16} />}{copied ? "Copied" : "Copy"}
            </button>
          </div>
          <p className="max-w-[80ch] select-text whitespace-pre-wrap text-cell leading-6 text-ink">{quote}</p>
        </div>
      )}
    </div>
  );
}
