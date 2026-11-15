import { parseIsoDate, type IsoDate } from "./date";
import { invoiceLabel } from "./invoice-period";
import { sumCents, type Cents } from "./money";
import type { Expense, Income, Invoice, Reservation } from "./types";

export type InvoiceStatus = "upcoming" | "open" | "closed" | "settled";

export interface InvoiceSummary {
  invoiceId: string;
  label: string;
  periodStart: IsoDate;
  periodEnd: IsoDate;
  status: InvoiceStatus;
  receivedCents: Cents;
  expectedIncomeCents: Cents;
  paidCents: Cents;
  pendingCents: Cents;
  reservedCents: Cents;
  balanceCents: Cents;
  freeCents: Cents;
  gapCents: Cents;
}

export interface InvoiceEntries {
  incomes: readonly Income[];
  expenses: readonly Expense[];
  reservations: readonly Reservation[];
}

// "upcoming": not started. "open": today is inside the period. "closed": period over but still
// has unpaid expenses (money may still arrive for it). "settled": period over and fully paid.
export function invoiceStatus(invoice: Invoice, expenses: readonly Expense[], today: IsoDate): InvoiceStatus {
  if (today < invoice.periodStart) return "upcoming";
  if (today <= invoice.periodEnd) return "open";
  return expenses.some((e) => e.invoiceId === invoice.id && e.status === "pending") ? "closed" : "settled";
}

function startMonthLabel(periodStart: IsoDate): string {
  const { year, month } = parseIsoDate(periodStart);
  return invoiceLabel({ year, month });
}

function incomeTotals(incomes: readonly Income[]): { receivedCents: Cents; expectedIncomeCents: Cents } {
  const received = incomes.filter((i) => i.status === "received");
  const receivable = incomes.filter((i) => i.status === "receivable");
  return {
    receivedCents: sumCents(received.map((i) => i.receivedCents ?? i.amountCents)),
    expectedIncomeCents: sumCents(receivable.map((i) => i.amountCents)),
  };
}

function expenseTotals(
  expenses: readonly Expense[],
  reservations: readonly Reservation[],
): { paidCents: Cents; pendingCents: Cents; reservedCents: Cents } {
  const paid = expenses.filter((e) => e.status === "paid");
  const pending = expenses.filter((e) => e.status === "pending");
  const pendingIds = new Set(pending.map((e) => e.id));
  const active = reservations.filter((r) => r.status === "active" && pendingIds.has(r.expenseId));
  return {
    paidCents: sumCents(paid.map((e) => e.paidCents ?? e.amountCents)),
    pendingCents: sumCents(pending.map((e) => e.amountCents)),
    reservedCents: sumCents(active.map((r) => r.amountCents)),
  };
}

export function summarizeInvoice(invoice: Invoice, entries: InvoiceEntries, today: IsoDate): InvoiceSummary {
  const expenses = entries.expenses.filter((e) => e.invoiceId === invoice.id);
  const incomes = entries.incomes.filter((i) => i.invoiceId === invoice.id);
  const income = incomeTotals(incomes);
  const expense = expenseTotals(expenses, entries.reservations);
  const balanceCents = income.receivedCents - expense.paidCents;

  return {
    invoiceId: invoice.id,
    label: startMonthLabel(invoice.periodStart),
    periodStart: invoice.periodStart,
    periodEnd: invoice.periodEnd,
    status: invoiceStatus(invoice, expenses, today),
    ...income,
    ...expense,
    balanceCents,
    freeCents: balanceCents - expense.reservedCents,
    gapCents: Math.max(0, expense.pendingCents - Math.max(0, balanceCents)),
  };
}

export function summarizeInvoices(
  invoices: readonly Invoice[],
  entries: InvoiceEntries,
  today: IsoDate,
): InvoiceSummary[] {
  return invoices.map((invoice) => summarizeInvoice(invoice, entries, today));
}

const byStartAscending = (a: InvoiceSummary, b: InvoiceSummary): number => a.periodStart.localeCompare(b.periodStart);

export interface TransitView {
  closed: InvoiceSummary[];
  open: InvoiceSummary | null;
}

// The "em trânsito" screen: closed invoices still being paid off, next to the open one.
// Settled invoices leave this view; they stay reachable through the history.
export function selectTransitView(summaries: readonly InvoiceSummary[]): TransitView {
  const closed = summaries.filter((s) => s.status === "closed").sort(byStartAscending);
  const open = summaries.filter((s) => s.status === "open").sort(byStartAscending).at(-1) ?? null;
  return { closed, open };
}

// Every invoice (upcoming, open, closed and settled), newest first, with the same totals.
export function invoiceHistory(summaries: readonly InvoiceSummary[]): InvoiceSummary[] {
  return [...summaries].sort((a, b) => byStartAscending(b, a));
}
