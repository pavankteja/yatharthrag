import * as TabsPrimitive from "@radix-ui/react-tabs";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export const Tabs = TabsPrimitive.Root;

export function TabsList({ className, ...p }: ComponentProps<typeof TabsPrimitive.List>) {
  return <TabsPrimitive.List className={cn("flex h-12 shrink-0 items-end gap-5 border-b border-line px-4 md:gap-6 md:px-6", className)} {...p} />;
}

export function TabsTrigger({ className, ...p }: ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        "-mb-px h-12 border-b-[3px] border-transparent px-0.5 text-base text-ink-2 hover:text-ink",
        "data-[state=active]:border-accent data-[state=active]:font-semibold data-[state=active]:text-ink",
        className)}
      {...p}
    />
  );
}

export function TabsContent({ className, ...p }: ComponentProps<typeof TabsPrimitive.Content>) {
  return <TabsPrimitive.Content className={cn("min-h-0 flex-1 outline-none", className)} {...p} />;
}
