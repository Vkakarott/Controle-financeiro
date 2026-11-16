import type { ReactNode } from "react";
import type { Income } from "@/domain/types";
import { formatDate, formatMoney, invoiceName, PRIORITY_LABEL } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { InvoiceDetail as Detail, InvoiceOption } from "@/server/services/dashboard";
import { InvoiceSelector } from "./invoice-selector";
import { InvoiceSummaryCard } from "./invoice-summary";
import { Empty, Section } from "./section";

type DetailExpense = Detail["expenses"][number];

interface InvoiceDetailProps {
  detail: Detail;
  options: InvoiceOption[];
  expenseActions?: (expense: DetailExpense) => ReactNode;
  incomeActions?: (income: Income) => ReactNode;
  toolbar?: ReactNode;
}

export function InvoiceDetail({ detail, options, expenseActions, incomeActions, toolbar }: InvoiceDetailProps) {
  const { summary } = detail;
  return (
    <Section title={`Fatura de ${invoiceName(summary.periodStart)}`} actions={<InvoiceSelector options={options} selectedId={summary.invoiceId} />}>
      <div className="flex flex-col gap-4">
        <InvoiceSummaryCard summary={summary} />
        {toolbar}
        <ExpenseTable expenses={detail.expenses} actions={expenseActions} />
        <IncomeTable incomes={detail.incomes} actions={incomeActions} />
      </div>
    </Section>
  );
}

// No overflow container around these tables: it would clip the absolute "Ações" panels.
const th = "px-2 py-1 text-left text-xs font-medium text-zinc-500";
const td = "px-2 py-1.5 align-top";

function ExpenseTable({ expenses, actions }: { expenses: DetailExpense[]; actions?: (e: DetailExpense) => ReactNode }) {
  if (expenses.length === 0) return <Empty>Nenhuma despesa nesta fatura.</Empty>;
  return (
    <div>
      <h3 className="mb-1 text-sm font-semibold">Despesas</h3>
      <table className="w-full text-sm">
        <thead>
          <tr>
            <th className={th}>Nome</th>
            <th className={th}>Vencimento</th>
            <th className={cn(th, "text-right")}>Valor</th>
            <th className={th}>Prioridade</th>
            <th className={cn(th, "text-right")}>Reservado</th>
            <th className={th}>Situação</th>
            {actions && <th className={th} />}
          </tr>
        </thead>
        <tbody>
          {expenses.map((e) => (
            <tr key={e.id} className="border-t border-zinc-100 dark:border-zinc-800">
              <td className={td}>{e.name}</td>
              <td className={td}>{formatDate(e.dueDate)}</td>
              <td className={cn(td, "text-right tabular-nums")}>{formatMoney(e.amountCents)}</td>
              <td className={td}>{PRIORITY_LABEL[e.priority]}</td>
              <td className={cn(td, "text-right tabular-nums")}>{e.reservedCents > 0 ? formatMoney(e.reservedCents) : "—"}</td>
              <td className={td}>{expenseSituation(e)}</td>
              {actions && <td className={td}>{actions(e)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function expenseSituation(e: DetailExpense): string {
  if (e.status === "paid") return `Paga em ${formatDate(e.paidAt ?? e.dueDate)} (${formatMoney(e.paidCents ?? e.amountCents)})`;
  return e.availableFrom ? `Pendente; libera em ${formatDate(e.availableFrom)}` : "Pendente";
}

function IncomeTable({ incomes, actions }: { incomes: Income[]; actions?: (i: Income) => ReactNode }) {
  if (incomes.length === 0) return <Empty>Nenhuma entrada nesta fatura.</Empty>;
  return (
    <div>
      <h3 className="mb-1 text-sm font-semibold">Entradas</h3>
      <table className="w-full text-sm">
        <thead>
          <tr>
            <th className={th}>Nome</th>
            <th className={th}>Previsão</th>
            <th className={cn(th, "text-right")}>Valor</th>
            <th className={th}>Situação</th>
            {actions && <th className={th} />}
          </tr>
        </thead>
        <tbody>
          {incomes.map((i) => (
            <tr key={i.id} className="border-t border-zinc-100 dark:border-zinc-800">
              <td className={td}>{i.name}</td>
              <td className={td}>{formatDate(i.expectedDate)}</td>
              <td className={cn(td, "text-right tabular-nums")}>{formatMoney(i.amountCents)}</td>
              <td className={td}>
                {i.status === "received" ? `Recebida em ${formatDate(i.receivedAt ?? i.expectedDate)} (${formatMoney(i.receivedCents ?? i.amountCents)})` : "A receber"}
              </td>
              {actions && <td className={td}>{actions(i)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
