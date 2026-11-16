import type { InvoiceStatus } from "@/domain/invoice-summary";
import { INVOICE_STATUS_LABEL } from "@/lib/format";
import { cn } from "@/lib/utils";

const TONE: Record<InvoiceStatus, string> = {
  upcoming: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  open: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300",
  closed: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  settled: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
};

export function StatusBadge({ status }: { status: InvoiceStatus }) {
  return <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", TONE[status])}>{INVOICE_STATUS_LABEL[status]}</span>;
}
