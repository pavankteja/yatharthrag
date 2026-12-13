import type { CSSProperties } from "react";
import { pct } from "@/lib/format";
import type { Headline } from "@/lib/headline";
import { cn } from "@/lib/utils";
import { InfoTip } from "./InfoTip";

/** A row of headline figures in one panel, divided by hairlines. Each figure is the evidence for one claim
 *  (with its denominator), and when `onOpen` is set it links to the full evaluation. */
export function FigureRow({ items, onOpen, className }: { items: Headline[]; onOpen?: (key: string) => void; className?: string }) {
  return (
    <div className={cn("grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line md:grid-cols-[repeat(var(--cols),minmax(0,1fr))]", className)}
      style={{ "--cols": items.length } as CSSProperties}>
      {items.map((h) => {
        const span = "last:odd:col-span-2 md:last:odd:col-span-1";
        const body = (
          <>
            <div className="flex flex-wrap items-baseline gap-x-2 tnum">
              {h.ratio ? (
                <>
                  <span className="text-2xl font-semibold text-ink">{h.ratio.num}/{h.ratio.den}</span>
                  <span className="text-base font-medium text-ink-2">{pct(h.ratio.num, h.ratio.den, 0)}</span>
                </>
              ) : (
                <>
                  <span className="text-2xl font-semibold text-ink">{h.figure ?? "n/a"}</span>
                  {h.note && <span className="text-base font-medium text-ink-2">{h.note}</span>}
                </>
              )}
            </div>
            <div className="mt-1 text-base font-medium text-ink">
              {h.label.split(" ").slice(0, -1).join(" ")}{" "}
              <span className="whitespace-nowrap">{h.label.split(" ").slice(-1)[0]}<InfoTip label={`About ${h.label}`} className="relative z-10 ml-0.5 align-middle">{h.metric}</InfoTip></span>
            </div>
          </>
        );
        // Clickable figures use a stretched button under the content, so the info tip is not nested in it.
        return onOpen ? (
          <div key={h.key} className={cn("relative bg-surface px-4 py-3.5 hover:bg-accent-weak md:px-5", span)}>
            <button onClick={() => onOpen(h.key)} title="Open the evaluation" aria-label={`${h.label}: open the evaluation`}
              className="absolute inset-0" />
            {body}
          </div>
        ) : (
          <div key={h.key} className={cn("bg-surface px-4 py-3.5 md:px-5", span)}>{body}</div>
        );
      })}
    </div>
  );
}
