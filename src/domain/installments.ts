import { monthsBetween, parseIsoDate } from "./date";
import type { EntryDraft } from "./draft";
import { dateInPeriod, type InvoicePeriod } from "./invoice-period";
import type { InstallmentPlan, Invoice } from "./types";

function monthsFromFirst(plan: InstallmentPlan, period: InvoicePeriod): number {
  const first = parseIsoDate(plan.firstInvoiceStart);
  const current = parseIsoDate(period.start);
  return monthsBetween({ year: first.year, month: first.month }, { year: current.year, month: current.month });
}

// 1-based installment number that falls in the period, or null when the plan does not reach it.
export function installmentNumberForPeriod(plan: InstallmentPlan, period: InvoicePeriod): number | null {
  const number = monthsFromFirst(plan, period) + 1;
  return number >= 1 && number <= plan.totalInstallments ? number : null;
}

// Installments whose invoice started before the current one (the current installment is not counted).
export function installmentsBefore(plan: InstallmentPlan, currentPeriod: InvoicePeriod): number {
  return Math.min(plan.totalInstallments, Math.max(0, monthsFromFirst(plan, currentPeriod)));
}

export function remainingInstallments(plan: InstallmentPlan, currentPeriod: InvoicePeriod): number {
  return plan.totalInstallments - installmentsBefore(plan, currentPeriod);
}

export function isPlanActive(plan: InstallmentPlan, currentPeriod: InvoicePeriod): boolean {
  return remainingInstallments(plan, currentPeriod) > 0;
}

export function installmentKey(planId: string, installmentNumber: number): string {
  return `${planId}#${installmentNumber}`;
}

export interface InstallmentInput {
  plans: readonly InstallmentPlan[];
  invoice: Invoice;
  existingKeys: ReadonlySet<string>; // installmentKey() of installments already created
}

function buildDraft(plan: InstallmentPlan, invoice: Invoice, number: number, date: string): EntryDraft {
  return {
    kind: "expense",
    name: `${plan.description} (${number}/${plan.totalInstallments})`,
    amountCents: plan.amountCents,
    categoryId: plan.categoryId,
    priority: plan.priority,
    date,
    availableFrom: null,
    invoiceId: invoice.id,
    templateId: null,
    installmentPlanId: plan.id,
    installmentNumber: number,
  };
}

// Idempotent: an installment already created is never generated again.
export function generateInstallmentDrafts({ plans, invoice, existingKeys }: InstallmentInput): EntryDraft[] {
  const period = { start: invoice.periodStart, end: invoice.periodEnd };
  const drafts: EntryDraft[] = [];

  for (const plan of plans) {
    const number = installmentNumberForPeriod(plan, period);
    if (number === null || existingKeys.has(installmentKey(plan.id, number))) continue;
    const date = dateInPeriod(period, plan.dayOfMonth);
    if (date !== null) drafts.push(buildDraft(plan, invoice, number, date));
  }
  return drafts;
}
