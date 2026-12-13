import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { Tone } from "@/lib/outcome";

const TONES: Record<Tone, string> = {
  green: "border-ok/35 bg-ok/10 text-ok",
  amber: "border-warn/50 bg-warn/12 text-warn-dark",
  red: "border-bad/35 bg-bad/10 text-bad",
  slate: "border-err/40 bg-err/10 text-ink-2",
  blue: "border-accent/35 bg-accent-weak text-accent",
  wrong: "border-wrong/35 bg-wrong/10 text-wrong",
  neutral: "border-line-strong bg-surface text-ink-2",
};

/** A semantic status label. 14 px, never smaller: it carries the outcome. */
export function Badge({ tone = "neutral", children, className, title }: {
  tone?: Tone; children: ReactNode; className?: string; title?: string;
}) {
  return (
    <span title={title} className={cn(
      "inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded border px-2 text-sm font-medium", TONES[tone], className)}>
      {children}
    </span>
  );
}
