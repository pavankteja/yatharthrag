import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

// Readable data tables: 15 px cells, rows at least 44 px, headers at 14 px, the outer columns aligned
// with the 24 px panel padding.
export const Table = ({ className, ...p }: ComponentProps<"table">) => (
  <table className={cn("w-full border-collapse text-cell tnum", className)} {...p} />
);
export const Th = ({ className, ...p }: ComponentProps<"th">) => (
  <th className={cn("sticky top-0 z-[1] h-11 border-b border-line bg-subtle px-3 text-left align-middle text-sm font-medium text-ink-2 whitespace-nowrap first:pl-4 last:pr-4 md:first:pl-6 md:last:pr-6", className)} {...p} />
);
export const Td = ({ className, ...p }: ComponentProps<"td">) => (
  <td className={cn("h-11 border-b border-line px-3 py-2 align-middle first:pl-4 last:pr-4 md:first:pl-6 md:last:pr-6", className)} {...p} />
);
