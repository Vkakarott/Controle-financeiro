"use client";

import { useRouter } from "next/navigation";
import type { InvoiceOption } from "@/server/services/dashboard";
import { INVOICE_STATUS_LABEL, invoiceName } from "@/lib/format";

export function InvoiceSelector({ options, selectedId }: { options: InvoiceOption[]; selectedId: string | null }) {
  const router = useRouter();
  return (
    <select
      aria-label="Escolher fatura"
      value={selectedId ?? ""}
      onChange={(event) => router.push(`/?fatura=${event.target.value}`)}
      className="rounded-md border border-zinc-300 bg-white px-2 py-1 text-sm dark:border-zinc-700 dark:bg-zinc-900"
    >
      {options.map((option) => (
        <option key={option.invoiceId} value={option.invoiceId}>
          {invoiceName(option.periodStart)} ({INVOICE_STATUS_LABEL[option.status]})
        </option>
      ))}
    </select>
  );
}
