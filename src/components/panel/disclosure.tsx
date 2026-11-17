import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

// Native <details>: opens without JavaScript, and acts as the "are you sure?" step for deletes.
interface DisclosureProps {
  label: string;
  itemName?: string; // read by screen readers after the label: "Ações de Wi-Fi"
  children: ReactNode;
  className?: string;
  align?: "left" | "right";
  // Below `md`, the panel opens in the flow (full width, pushing content down) instead of floating.
  inlineOnNarrow?: boolean;
}

export function Disclosure({ label, itemName, children, className, align = "left", inlineOnNarrow = false }: DisclosureProps) {
  return (
    <details className={cn("group relative", className)}>
      <summary className="w-fit cursor-pointer list-none rounded-md border border-zinc-300 px-2.5 py-1 text-sm hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
        {label}
        {itemName && <span className="sr-only"> de {itemName}</span>}
      </summary>
      <div
        className={cn(
          "z-10 mt-2 w-[min(28rem,90vw)] rounded-lg border border-zinc-200 bg-white p-3 shadow-lg dark:border-zinc-700 dark:bg-zinc-900",
          align === "right" && "absolute right-0",
          inlineOnNarrow && "max-md:static max-md:w-full",
        )}
      >
        {children}
      </div>
    </details>
  );
}
