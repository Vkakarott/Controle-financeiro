import Link from "next/link";
import type { UpcomingItem } from "@/domain/upcoming";
import { daysLabel, formatDate, formatMoney, PRIORITY_LABEL } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Empty, Section } from "./section";

const LIMIT = 10;

function when(item: UpcomingItem): string {
  if (!item.payable) return `libera ${daysLabel(item.daysUntilAvailable)}`;
  return item.overdue ? `venceu ${daysLabel(item.daysUntilDue)}` : `vence ${daysLabel(item.daysUntilDue)}`;
}

// Pending expenses of every invoice, by due date and then priority.
export function Upcoming({ items }: { items: UpcomingItem[] }) {
  const shown = items.slice(0, LIMIT);
  return (
    <Section title="Próximos vencimentos">
      {shown.length === 0 ? (
        <Empty>Nenhuma despesa pendente.</Empty>
      ) : (
        <ul className="flex flex-col divide-y divide-zinc-100 text-sm dark:divide-zinc-800">
          {shown.map((item) => (
            <li key={item.expense.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-1.5">
              <Link href={`/?fatura=${item.expense.invoiceId}`} className="font-medium hover:underline">
                {item.expense.name}
              </Link>
              <span className="tabular-nums">{formatMoney(item.expense.amountCents)}</span>
              <span className="text-zinc-500">{formatDate(item.expense.dueDate)}</span>
              <span className={cn("text-xs", item.overdue ? "font-semibold text-red-600 dark:text-red-400" : "text-zinc-500")}>{when(item)}</span>
              {item.expense.priority !== "none" && <span className="text-xs text-zinc-500">prioridade {PRIORITY_LABEL[item.expense.priority].toLowerCase()}</span>}
            </li>
          ))}
        </ul>
      )}
      {items.length > LIMIT && <p className="mt-2 text-xs text-zinc-500">E mais {items.length - LIMIT} pendentes nas faturas.</p>}
    </Section>
  );
}
