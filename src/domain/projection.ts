import { addDays, type IsoDate } from "./date";
import type { EntryDraft } from "./draft";
import { generateInstallmentDrafts, installmentKey } from "./installments";
import { invoiceKeyContaining, invoicePeriod, isDateInPeriod, periodAfter } from "./invoice-period";
import { invoiceStatus, type InvoiceStatus } from "./invoice-summary";
import { sumCents, type Cents } from "./money";
import { generateRecurringDrafts } from "./recurrence";
import type { Expense, Income, InstallmentPlan, Invoice, RecurringTemplate } from "./types";

export interface ProjectionInput {
  today: IsoDate;
  invoiceStartDay: number;
  realBalanceCents: Cents;
  invoices: readonly Invoice[]; // invoices that already exist in the database
  incomes: readonly Income[];
  expenses: readonly Expense[];
  templates: readonly RecurringTemplate[];
  plans: readonly InstallmentPlan[];
  count: number; // how many invoices to project, starting from the current one
}

export interface ProjectionRow {
  invoiceId: string | null; // null when the invoice does not exist yet
  label: string;
  periodStart: IsoDate;
  periodEnd: IsoDate;
  status: InvoiceStatus;
  expectedIncomeCents: Cents;
  expectedExpenseCents: Cents;
  netCents: Cents;
  endingBalanceCents: Cents;
  belowZero: boolean;
}

interface Slot {
  invoice: Invoice;
  persisted: boolean;
}

const virtualInvoice = (periodStart: IsoDate, periodEnd: IsoDate): Invoice => ({
  id: `virtual:${periodStart}`,
  periodStart,
  periodEnd,
});

function findCurrentSlot({ invoices, invoiceStartDay, today }: ProjectionInput): Slot {
  const existing = invoices.find((i) => isDateInPeriod({ start: i.periodStart, end: i.periodEnd }, today));
  if (existing) return { invoice: existing, persisted: true };
  const period = invoicePeriod(invoiceStartDay, invoiceKeyContaining(invoiceStartDay, today));
  return { invoice: virtualInvoice(period.start, period.end), persisted: false };
}

function nextSlot(previous: Invoice, input: ProjectionInput): Slot {
  const start = addDays(previous.periodEnd, 1);
  const existing = input.invoices.find((i) => i.periodStart === start);
  if (existing) return { invoice: existing, persisted: true };
  const period = periodAfter(previous.periodEnd, input.invoiceStartDay);
  return { invoice: virtualInvoice(period.start, period.end), persisted: false };
}

function hasOutstanding(invoice: Invoice, input: ProjectionInput): boolean {
  return (
    input.expenses.some((e) => e.invoiceId === invoice.id && e.status === "pending") ||
    input.incomes.some((i) => i.invoiceId === invoice.id && i.status === "receivable")
  );
}

// Past invoices still waiting for money or payments come first, then the current one and the future.
function collectSlots(input: ProjectionInput, current: Slot): Slot[] {
  const closed = input.invoices
    .filter((i) => i.periodEnd < current.invoice.periodStart && hasOutstanding(i, input))
    .sort((a, b) => a.periodStart.localeCompare(b.periodStart))
    .map((invoice) => ({ invoice, persisted: true }));

  const slots = [current];
  while (slots.length < input.count) slots.push(nextSlot(slots[slots.length - 1].invoice, input));
  return [...closed, ...slots];
}

function draftsFor(slot: Slot, input: ProjectionInput): EntryDraft[] {
  const { invoice } = slot;
  const incomes = input.incomes.filter((i) => i.invoiceId === invoice.id);
  const expenses = input.expenses.filter((e) => e.invoiceId === invoice.id);
  const templateIds = new Set([...incomes, ...expenses].flatMap((e) => (e.templateId ? [e.templateId] : [])));
  const planKeys = new Set(
    expenses.flatMap((e) => (e.installmentPlanId && e.installmentNumber ? [installmentKey(e.installmentPlanId, e.installmentNumber)] : [])),
  );
  return [
    ...generateRecurringDrafts({ templates: input.templates, invoice, existingTemplateIds: templateIds }),
    ...generateInstallmentDrafts({ plans: input.plans, invoice, existingKeys: planKeys }),
  ];
}

function expectedTotals(slot: Slot, input: ProjectionInput, includeDrafts: boolean): { income: Cents; expense: Cents } {
  const id = slot.invoice.id;
  const drafts = includeDrafts ? draftsFor(slot, input) : [];
  const income = input.incomes.filter((i) => i.invoiceId === id && i.status === "receivable").map((i) => i.amountCents);
  const expense = input.expenses.filter((e) => e.invoiceId === id && e.status === "pending").map((e) => e.amountCents);
  return {
    income: sumCents([...income, ...drafts.filter((d) => d.kind === "income").map((d) => d.amountCents)]),
    expense: sumCents([...expense, ...drafts.filter((d) => d.kind === "expense").map((d) => d.amountCents)]),
  };
}

function toRow(slot: Slot, input: ProjectionInput, startingBalance: Cents): ProjectionRow {
  const { invoice } = slot;
  const status = invoiceStatus(invoice, input.expenses, input.today);
  const totals = expectedTotals(slot, input, status !== "closed" && status !== "settled");
  const netCents = totals.income - totals.expense;
  const endingBalanceCents = startingBalance + netCents;

  return {
    invoiceId: slot.persisted ? invoice.id : null,
    label: invoice.periodStart.slice(0, 7),
    periodStart: invoice.periodStart,
    periodEnd: invoice.periodEnd,
    status,
    expectedIncomeCents: totals.income,
    expectedExpenseCents: totals.expense,
    netCents,
    endingBalanceCents,
    belowZero: endingBalanceCents < 0,
  };
}

// Projects the real balance forward invoice by invoice: what is still expected to come in and go out,
// including recurring entries and installments that do not exist yet. Reservations are not an input:
// reserved money has not left the account, so it does not change the projected balance.
export function projectInvoices(input: ProjectionInput): ProjectionRow[] {
  const rows: ProjectionRow[] = [];
  let balance = input.realBalanceCents;

  for (const slot of collectSlots(input, findCurrentSlot(input))) {
    const row = toRow(slot, input, balance);
    rows.push(row);
    balance = row.endingBalanceCents;
  }
  return rows;
}
