import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Sheet({ open, onOpenChange, title, description, children, side = "right", bare }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: string; children: ReactNode;
  side?: "left" | "right"; bare?: boolean;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-[rgba(16,35,63,.24)]" />
        <Dialog.Content className={cn("fixed inset-y-0 z-50 flex w-full max-w-[560px] flex-col bg-surface outline-none",
          side === "right" ? "right-0 border-l border-line shadow-[-4px_0_24px_rgba(16,35,63,.16)]" : "left-0 border-r border-line shadow-[4px_0_24px_rgba(16,35,63,.16)]")}>
          <div className="flex items-start justify-between gap-4 border-b border-line px-4 pb-4 pt-4 md:px-6 md:pt-5">
            <div className="min-w-0">
              <Dialog.Title className="text-lg font-semibold">{title}</Dialog.Title>
              {description && <Dialog.Description className="mt-0.5 break-all font-mono text-sm text-ink-3">{description}</Dialog.Description>}
            </div>
            <Dialog.Close className="inline-flex size-11 shrink-0 md:size-9 items-center justify-center rounded text-ink-2 hover:bg-subtle hover:text-ink" aria-label="Close">
              <X size={20} aria-hidden />
            </Dialog.Close>
          </div>
          <div className={cn("min-h-0 flex-1 overflow-auto", !bare && "px-4 py-5 md:px-6")}>{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
