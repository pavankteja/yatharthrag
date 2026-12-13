import { useState } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";
import { ROLE_ACCESS } from "@/lib/roles";
import type { SourceDoc } from "@/types";
import { Panel } from "./Panel";
import { Badge } from "./ui/badge";
import { Table, Td, Th } from "./ui/table";

/** Short sha256 with a copy button; the full hash is in the tooltip and on the clipboard. */
function Sha({ value }: { value?: string | null }) {
  const [copied, setCopied] = useState(false);
  if (!value) return <span className="text-ink-3">–</span>;
  return (
    <button title={`${value} (click to copy)`} aria-label={`Copy sha256 ${value}`}
      onClick={() => navigator.clipboard?.writeText(value).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1200); }, () => undefined)}
      className="inline-flex min-h-11 items-center gap-1.5 rounded font-mono text-sm text-ink-2 hover:text-accent md:min-h-0">
      {value.slice(0, 10)}…
      {copied ? <Check aria-hidden size={15} className="text-ok" /> : <Copy aria-hidden size={15} className="text-ink-3" />}
      <span className="sr-only">{copied ? "copied" : ""}</span>
    </button>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-8 items-center justify-between gap-3">
      <dt className="text-ink-2">{label}</dt><dd className="min-w-0 text-right text-ink">{children}</dd>
    </div>
  );
}

export function CorpusTable({ docs }: { docs: SourceDoc[] }) {
  const maxChunks = Math.max(1, ...docs.map((d) => d.chunks));
  const total = docs.reduce((a, d) => a + d.chunks, 0);
  const sorted = [...docs].sort((a, b) => b.chunks - a.chunks);
  return (
    <Panel title="Corpus" flush
      badge={<span className="rounded bg-subtle px-2 py-0.5 text-sm font-medium text-ink-2 ring-1 ring-line tnum">{docs.length} docs, {total} chunks</span>}
      info="Everything an answer can be based on. The bar shows each document's share of the chunks; a customer sees only the public collection.">
      <ul className="divide-y divide-line border-t border-line xl:hidden">
        {sorted.map((d) => (
          <li key={d.doc_id} className="px-6 py-3">
            <div className="text-base text-ink">{d.title}</div>
            <div className="break-all font-mono text-sm text-ink-3">{d.doc_id}</div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Badge tone={d.collection === "public" ? "neutral" : "blue"}>{d.collection}</Badge>
              <span className="text-sm text-ink-3">{(ROLE_ACCESS[d.collection] ?? []).join(", ")}</span>
            </div>
            <dl className="mt-2 text-cell tnum">
              <Field label="Version">{d.version_date?.replace(/^updated as on\s*/i, "") ?? "–"}</Field>
              <Field label="Fetched">{d.fetched ?? "–"}</Field>
              <Field label="Pages">{d.pages}</Field>
              <Field label="Chunks">
                <span className="flex items-center gap-3">
                  <span>{d.chunks}</span>
                  <span className="h-2.5 w-24 rounded-sm bg-subtle ring-1 ring-line ring-inset"><span className="block h-full rounded-sm bg-data" style={{ width: `${(d.chunks / maxChunks) * 100}%` }} /></span>
                </span>
              </Field>
              <Field label="sha256"><Sha value={d.sha256} /></Field>
              <Field label="Source">
                {d.url ? (
                  <a href={d.url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1.5 text-sm text-accent underline">
                    {new URL(d.url).hostname}<ExternalLink aria-hidden size={14} />
                  </a>
                ) : "–"}
              </Field>
            </dl>
          </li>
        ))}
      </ul>
      <div className="hidden overflow-x-clip border-t border-line xl:block">
        <Table>
          <thead>
            <tr>
              {["document", "collection (visible to)", "version", "fetched", "pages", "chunks (coverage)", "sha256", "source"].map((h) => (
                <Th key={h} className={h === "pages" ? "text-right" : undefined}>{h}</Th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((d) => (
              <tr key={d.doc_id} className="hover:bg-subtle">
                <Td className="min-w-[248px] max-w-[380px] py-3">
                  <div className="text-ink">{d.title}</div>
                  <div className="font-mono text-sm text-ink-3">{d.doc_id}</div>
                </Td>
                <Td className="min-w-40">
                  <Badge tone={d.collection === "public" ? "neutral" : "blue"}>{d.collection}</Badge>
                  <div className="mt-1 text-sm text-ink-3">{(ROLE_ACCESS[d.collection] ?? []).join(", ")}</div>
                </Td>
                <Td className="min-w-28 whitespace-nowrap text-ink-2" title={d.version_date ?? undefined}>{d.version_date?.replace(/^updated as on\s*/i, "") ?? "–"}</Td>
                <Td className="whitespace-nowrap text-ink-2">{d.fetched ?? "–"}</Td>
                <Td className="text-right">{d.pages}</Td>
                <Td>
                  <div className="flex items-center gap-3">
                    <span className="w-9 text-right">{d.chunks}</span>
                    <div className="h-2.5 w-16 rounded-sm bg-subtle ring-1 2xl:w-24 ring-line ring-inset"><div className="h-full rounded-sm bg-data" style={{ width: `${(d.chunks / maxChunks) * 100}%` }} /></div>
                  </div>
                </Td>
                <Td><Sha value={d.sha256} /></Td>
                <Td className="whitespace-nowrap">
                  {d.url ? (
                    <a href={d.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-sm text-accent underline" title={d.url}>
                      {new URL(d.url).hostname}<ExternalLink aria-hidden size={14} />
                    </a>
                  ) : "–"}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
    </Panel>
  );
}
