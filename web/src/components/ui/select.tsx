import * as SelectPrimitive from "@radix-ui/react-select";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export interface Option<T extends string> {
  value: T;
  label: string;
  hint?: string;
  /** Shown in the trigger below xl. */
  short?: string;
}

/** A labelled select. `tone="dark"` is for the navy app bar. */
export function Select<T extends string>({ value, onChange, options, label, className, disabled, tone = "light" }: {
  value: T; onChange: (v: T) => void; options: Option<T>[]; label: string; className?: string; disabled?: boolean;
  tone?: "light" | "dark";
}) {
  const current = options.find((o) => o.value === value);
  const dark = tone === "dark";
  return (
    <SelectPrimitive.Root value={value} onValueChange={(v) => onChange(v as T)} disabled={disabled}>
      <SelectPrimitive.Trigger aria-label={label}
        className={cn("inline-flex h-11 items-center gap-2 rounded border px-3 text-sm lg:h-9 disabled:opacity-60",
          dark ? "border-bar-line bg-bar-2 text-bar-text hover:border-bar-text-2"
            : "border-line-strong bg-surface text-ink hover:border-ink-3",
          className)}>
        <span className={dark ? "text-bar-text-2" : "text-ink-3"}>{label}</span>
        <span className="min-w-0 truncate font-medium">
          <SelectPrimitive.Value>{current?.short ? <><span className="xl:hidden">{current.short}</span><span className="hidden xl:inline">{current.label}</span></> : current?.label}</SelectPrimitive.Value>
        </span>
        <ChevronDown aria-hidden size={16} className={dark ? "text-bar-text-2" : "text-ink-3"} />
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content position="popper" sideOffset={4}
          className="z-50 min-w-[var(--radix-select-trigger-width)] max-w-[calc(100vw-1rem)] rounded border border-line bg-surface py-1 shadow-[0_4px_16px_rgba(16,35,63,.14)]">
          <SelectPrimitive.Viewport>
            {options.map((o) => (
              <SelectPrimitive.Item key={o.value} value={o.value}
                className="relative flex min-h-11 cursor-default select-none flex-col justify-center py-2 pl-9 pr-4 text-base text-ink outline-none data-[highlighted]:bg-accent-weak data-[state=checked]:font-medium">
                <SelectPrimitive.ItemIndicator className="absolute left-3 top-2.5 text-accent"><Check size={16} aria-hidden /></SelectPrimitive.ItemIndicator>
                <SelectPrimitive.ItemText>{o.label}</SelectPrimitive.ItemText>
                {o.hint && <span className="text-sm font-normal text-ink-3">{o.hint}</span>}
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}
