import { forwardRef, type KeyboardEvent } from "react";
import { ShieldCheck } from "lucide-react";

export const QuestionBox = forwardRef<HTMLTextAreaElement, {
  value: string; onChange: (v: string) => void; onSubmit: (q: string) => void; busy: boolean;
  piiTypes: string[]; maskedQuestion: string | null;
}>(function QuestionBox({ value, onChange, onSubmit, busy, piiTypes, maskedQuestion }, ref) {
  const submit = () => { if (value.trim() && !busy) onSubmit(value.trim()); };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); }
  };
  return (
    <section className="px-4 py-4 md:px-6 md:py-5">
      {piiTypes.length > 0 && (
        <div role="status" className="mb-4 flex gap-3 rounded-md border border-accent/30 bg-accent-weak px-4 py-3">
          <ShieldCheck aria-hidden size={20} className="mt-0.5 shrink-0 text-accent" />
          <div className="min-w-0">
            <div className="text-base font-medium text-ink">Masked before processing: {piiTypes.join(", ")}</div>
            {maskedQuestion && <div className="mt-1 break-words font-mono text-sm text-ink-2">{maskedQuestion}</div>}
          </div>
        </div>
      )}
      <label htmlFor="question" className="sr-only">Compliance question</label>
      <div className="flex items-stretch gap-3">
        <textarea id="question" ref={ref} value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={onKey}
          rows={2} placeholder="Ask a question about RBI or SBI rules"
          className="min-h-[72px] flex-1 resize-none rounded-md border border-line-strong bg-surface px-4 py-3 text-base text-ink outline-none placeholder:text-ink-3 focus:border-accent focus:ring-2 focus:ring-accent/20" />
        <button onClick={submit} disabled={busy || !value.trim()}
          className="w-20 rounded-md md:w-24 bg-accent text-base font-semibold text-white hover:brightness-110 disabled:cursor-not-allowed disabled:bg-line-strong disabled:text-ink-2">
          {busy ? "Asking" : "Ask"}
        </button>
      </div>
    </section>
  );
});
