import { Info } from "lucide-react";
import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Tooltip } from "./ui/tooltip";

/** Nuance that the page doesn't need at a glance (definitions, method notes): an info icon, text on hover or focus. */
export function InfoTip({ children, label = "Details", className }: { children: ReactNode; label?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Tooltip open={open} onOpenChange={setOpen} content={<div className="max-w-80 text-sm leading-5 text-ink">{children}</div>}>
      <button type="button" aria-label={label} onClick={(e) => { e.preventDefault(); setOpen(true); }}
        className={cn("relative inline-flex after:absolute after:-inset-2.5 after:content-[''] md:after:hidden size-6 shrink-0 items-center justify-center rounded-full align-middle text-ink-3 hover:bg-accent-weak hover:text-accent", className)}>
        <Info aria-hidden size={16} />
      </button>
    </Tooltip>
  );
}
