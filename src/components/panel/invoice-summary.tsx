import Link from "next/link";
import type { InvoiceSummary } from "@/domain/invoice-summary";
import type { Cents } from "@/domain/money";
import { formatMoney, formatPeriod, invoiceName } from "@/lib/format";
import { cn } from "@/lib/utils";
import { StatusBadge } from "./status-badge";

function totals(s: InvoiceSummary): { label: string; value: Cents; strong?: boolean }[] {
  return [
    { label: "Recebido", value: s.receivedCents },
    { label: "A receber", value: s.expectedIncomeCents },
    { label: "Pago", value: s.paidCents },
    { label: "A pagar", value: s.pendingCents },
    { label: "Reservado", value: s.reservedCents },
    { label: "Saldo da fatura", value: s.balanceCents, strong: true },
    { label: "Quanto falta", value: s.gapCents, strong: true },
  ];
}

export function InvoiceSummaryCard({ summary, linked = false }: { summary: InvoiceSummary; linked?: boolean }) {
  const name = invoiceName(summary.periodStart);
  return (
    <div className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        {linked ? (
          <Link href={`/?fatura=${summary.invoiceId}`} className="font-semibold capitalize hover:underline">
            {name}
          </Link>
        ) : (
          <span className="font-semibold capitalize">{name}</span>
        )}
        <StatusBadge status={summary.status} />
        <span className="text-xs text-zinc-500">{formatPeriod(summary.periodStart, summary.periodEnd)}</span>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
        {totals(summary).map((t) => (
          <div key={t.label} className="flex flex-col">
            <dt className="text-xs text-zinc-500">{t.label}</dt>
            <dd className={cn("tabular-nums", t.strong && "font-semibold", t.label === "Quanto falta" && t.value > 0 && "text-red-600 dark:text-red-400")}>
              {formatMoney(t.value)}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
