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

// One markup for both layouts: a table from `md` up, a list of cards below it (each cell shows its
// column name from `data-label`). No overflow container: it would clip the "Ações" panels.
const table = "w-full text-sm max-md:block";
const thead = "max-md:hidden";
const tbody = "max-md:flex max-md:flex-col max-md:gap-2";
const tr =
  "border-t border-zinc-100 dark:border-zinc-800 max-md:grid max-md:grid-cols-2 max-md:gap-x-3 max-md:gap-y-2 max-md:rounded-lg max-md:border max-md:border-zinc-200 max-md:p-3 max-md:dark:border-zinc-700";
const th = "px-2 py-1 text-left text-xs font-medium text-zinc-500";
const td = "px-2 py-1.5 align-top max-md:block max-md:p-0";
const labeled =
  "max-md:before:block max-md:before:text-xs max-md:before:text-zinc-500 max-md:before:content-[attr(data-label)]";
const num = "tabular-nums md:text-right";
const wide = "max-md:col-span-2";

function Cell({ label, className, children }: { label?: string; className?: string; children: ReactNode }) {
  return (
    <td data-label={label} className={cn(td, label && labeled, className)}>
      {children}
    </td>
  );
}

export function ExpenseTable({ expenses, actions }: { expenses: DetailExpense[]; actions?: (e: DetailExpense) => ReactNode }) {
  if (expenses.length === 0) return <Empty>Nenhuma despesa nesta fatura.</Empty>;
  return (
    <div>
      <h3 className="mb-1 text-sm font-semibold">Despesas</h3>
      <table className={table}>
        <thead className={thead}>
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
        <tbody className={tbody}>
          {expenses.map((e) => (
            <tr key={e.id} className={tr}>
              <Cell className={cn(wide, "max-md:font-medium")}>{e.name}</Cell>
              <Cell label="Vencimento">{formatDate(e.dueDate)}</Cell>
              <Cell label="Valor" className={num}>{formatMoney(e.amountCents)}</Cell>
              <Cell label="Prioridade">{PRIORITY_LABEL[e.priority]}</Cell>
              <Cell label="Reservado" className={num}>{e.reservedCents > 0 ? formatMoney(e.reservedCents) : "—"}</Cell>
              <Cell label="Situação" className={wide}>{expenseSituation(e)}</Cell>
              {actions && <Cell className={wide}>{actions(e)}</Cell>}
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

export function IncomeTable({ incomes, actions }: { incomes: Income[]; actions?: (i: Income) => ReactNode }) {
  if (incomes.length === 0) return <Empty>Nenhuma entrada nesta fatura.</Empty>;
  return (
    <div>
      <h3 className="mb-1 text-sm font-semibold">Entradas</h3>
      <table className={table}>
        <thead className={thead}>
          <tr>
            <th className={th}>Nome</th>
            <th className={th}>Previsão</th>
            <th className={cn(th, "text-right")}>Valor</th>
            <th className={th}>Situação</th>
            {actions && <th className={th} />}
          </tr>
        </thead>
        <tbody className={tbody}>
          {incomes.map((i) => (
            <tr key={i.id} className={tr}>
              <Cell className={cn(wide, "max-md:font-medium")}>{i.name}</Cell>
              <Cell label="Previsão">{formatDate(i.expectedDate)}</Cell>
              <Cell label="Valor" className={num}>{formatMoney(i.amountCents)}</Cell>
              <Cell label="Situação" className={wide}>{incomeSituation(i)}</Cell>
              {actions && <Cell className={wide}>{actions(i)}</Cell>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function incomeSituation(i: Income): string {
  if (i.status !== "received") return "A receber";
  return `Recebida em ${formatDate(i.receivedAt ?? i.expectedDate)} (${formatMoney(i.receivedCents ?? i.amountCents)})`;
}
