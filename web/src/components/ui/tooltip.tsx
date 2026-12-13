import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import type { ReactNode } from "react";

export const TooltipProvider = TooltipPrimitive.Provider;

export function Tooltip({ content, children, side = "bottom", open, onOpenChange }: {
  content: ReactNode; children: ReactNode; side?: "top" | "bottom" | "left" | "right";
  open?: boolean; onOpenChange?: (o: boolean) => void;
}) {
  return (
    <TooltipPrimitive.Root delayDuration={150} open={open} onOpenChange={onOpenChange}>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content side={side} sideOffset={6}
          className="z-50 max-w-96 rounded border border-line bg-surface px-3 py-2 text-sm text-ink shadow-[0_4px_16px_rgba(16,35,63,.14)]">
          {content}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}
