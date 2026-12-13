import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { InfoTip } from "./InfoTip";

/** A white section of a view with one hairline border. One level only: panels are never nested.
 *  The header is the title only: `question` (what the panel answers) and `info` (method notes) live in the info
 *  tip, so panels don't carry lines of explainer text. `badge` is for one key number next to the title.
 *  `flush` drops the body padding so a table can run edge to edge (its cells align to the 24 px padding). */
export function Panel({ title, question, info, badge, right, children, className, flush, fill }: {
  title: string; question?: ReactNode; info?: ReactNode; badge?: ReactNode; right?: ReactNode; children: ReactNode;
  className?: string; flush?: boolean;
  /** The body is a flex column, so a chart can grow to the panel's height (e.g. when a grid neighbour is taller). */
  fill?: boolean;
}) {
  const tip = question || info
    ? <>{question && <div className="font-semibold">{question}</div>}{info && <div className={question ? "mt-1" : ""}>{info}</div>}</>
    : null;
  return (
    <section className={cn("flex min-w-0 flex-col rounded-md border border-line bg-surface", className)}>
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 px-4 pb-4 pt-4 md:px-6 md:pt-5">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="flex items-center gap-1.5 text-lg font-semibold text-ink">{title}{tip && <InfoTip label={`About ${title}`}>{tip}</InfoTip>}</h2>
          {badge}
        </div>
        {right}
      </header>
      <div className={cn("min-h-0 flex-1", flush ? "" : "px-4 pb-5 md:px-6 md:pb-6", fill && "flex flex-col")}>{children}</div>
    </section>
  );
}

export function LegendItem({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-sm text-ink-2">
      <span className="size-3 rounded-sm" style={{ background: color }} />{label}
    </span>
  );
}
