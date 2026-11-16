import type { Balances } from "@/domain/balance";
import type { InvoiceSummary } from "@/domain/invoice-summary";
import { formatBRL, type Cents } from "@/domain/money";
import type { ProjectionRow } from "@/domain/projection";
import type { Expense, Income, InstallmentPlan, RecurringTemplate } from "@/domain/types";
import type { UpcomingItem } from "@/domain/upcoming";
import { INVOICE_STATUS_LABEL, invoiceName } from "@/lib/format";

// What the assistant sees. Money goes as text ("R$ 1.234,56"), never as bare cents, so it is
// never misread by a factor of 100. Dates stay ISO (YYYY-MM-DD).
const brl = (cents: Cents): string => formatBRL(cents);

export function balancesView(b: Balances) {
  return { real: brl(b.realCents), reserved: brl(b.reservedCents), free: brl(b.freeCents) };
}

export function invoiceView(s: InvoiceSummary) {
  return {
    invoiceId: s.invoiceId,
    name: invoiceName(s.periodStart),
    period: { start: s.periodStart, end: s.periodEnd },
    status: INVOICE_STATUS_LABEL[s.status],
    received: brl(s.receivedCents),
    toReceive: brl(s.expectedIncomeCents),
    paid: brl(s.paidCents),
    toPay: brl(s.pendingCents),
    reserved: brl(s.reservedCents),
    balance: brl(s.balanceCents),
    shortfall: brl(s.gapCents),
  };
}

function origin(e: Pick<Expense, "templateId" | "installmentPlanId" | "installmentNumber">): string | null {
  if (e.templateId) return "recorrência";
  return e.installmentPlanId ? `parcela ${e.installmentNumber}` : null;
}

export function expenseView(e: Expense & { reservedCents?: Cents }) {
  return {
    id: e.id,
    name: e.name,
    amount: brl(e.amountCents),
    dueDate: e.dueDate,
    availableFrom: e.availableFrom,
    priority: e.priority,
    status: e.status === "paid" ? "paga" : "pendente",
    paid: e.status === "paid" ? { amount: brl(e.paidCents ?? e.amountCents), on: e.paidAt } : null,
    reserved: e.reservedCents ? brl(e.reservedCents) : null,
    invoiceId: e.invoiceId,
    categoryId: e.categoryId,
    origin: origin(e),
  };
}

export function incomeView(i: Income) {
  return {
    id: i.id,
    name: i.name,
    amount: brl(i.amountCents),
    expectedDate: i.expectedDate,
    status: i.status === "received" ? "recebida" : "a receber",
    received: i.status === "received" ? { amount: brl(i.receivedCents ?? i.amountCents), on: i.receivedAt } : null,
    invoiceId: i.invoiceId,
    categoryId: i.categoryId,
    origin: i.templateId ? "recorrência" : null,
  };
}

export function upcomingView(item: UpcomingItem) {
  return { ...expenseView(item.expense), daysUntilDue: item.daysUntilDue, overdue: item.overdue, payableNow: item.payable };
}

export function projectionView(row: ProjectionRow) {
  return {
    name: invoiceName(row.periodStart),
    period: { start: row.periodStart, end: row.periodEnd },
    expectedIncome: brl(row.expectedIncomeCents),
    expectedExpenses: brl(row.expectedExpenseCents),
    endingBalance: brl(row.endingBalanceCents),
    belowZero: row.belowZero,
  };
}

export function templateView(t: RecurringTemplate) {
  return {
    id: t.id,
    kind: t.kind === "income" ? "entrada" : "despesa",
    name: t.name,
    amount: brl(t.amountCents),
    dayOfMonth: t.dayOfMonth,
    priority: t.priority,
    availableDaysBeforeDue: t.availableDaysBeforeDue,
    startDate: t.startDate,
    months: t.months,
    categoryId: t.categoryId,
  };
}

export function planView(p: InstallmentPlan & { createdInstallments?: number }) {
  return {
    id: p.id,
    description: p.description,
    installment: brl(p.amountCents),
    totalInstallments: p.totalInstallments,
    launched: p.createdInstallments ?? null,
    firstInvoice: invoiceName(p.firstInvoiceStart),
    dayOfMonth: p.dayOfMonth,
    priority: p.priority,
    categoryId: p.categoryId,
  };
}
