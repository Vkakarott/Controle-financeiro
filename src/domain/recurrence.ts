import { addDays, monthsBetween, parseIsoDate } from "./date";
import type { EntryDraft } from "./draft";
import { dateInPeriod, type InvoicePeriod } from "./invoice-period";
import type { Invoice, RecurringTemplate } from "./types";

function startMonth(date: string): { year: number; month: number } {
  const { year, month } = parseIsoDate(date);
  return { year, month };
}

// The template runs from the month of `startDate` for `months` consecutive invoices (null = forever).
export function templateAppliesToPeriod(template: RecurringTemplate, period: InvoicePeriod): boolean {
  if (template.startDate === null) return true;
  const elapsed = monthsBetween(startMonth(template.startDate), startMonth(period.start));
  if (elapsed < 0) return false;
  return template.months === null || elapsed < template.months;
}

function buildDraft(template: RecurringTemplate, invoice: Invoice, date: string): EntryDraft {
  const isExpense = template.kind === "expense";
  const availableFrom =
    isExpense && template.availableDaysBeforeDue !== null ? addDays(date, -template.availableDaysBeforeDue) : null;

  return {
    kind: template.kind,
    name: template.name,
    amountCents: template.amountCents,
    categoryId: template.categoryId,
    priority: template.priority,
    date,
    availableFrom,
    invoiceId: invoice.id,
    templateId: template.id,
    installmentPlanId: null,
    installmentNumber: null,
  };
}

export interface RecurrenceInput {
  templates: readonly RecurringTemplate[];
  invoice: Invoice;
  existingTemplateIds: ReadonlySet<string>; // templates already materialized in this invoice
}

// Idempotent: a template already materialized in the invoice is never generated again.
export function generateRecurringDrafts({ templates, invoice, existingTemplateIds }: RecurrenceInput): EntryDraft[] {
  const period = { start: invoice.periodStart, end: invoice.periodEnd };
  const drafts: EntryDraft[] = [];

  for (const template of templates) {
    if (existingTemplateIds.has(template.id) || !templateAppliesToPeriod(template, period)) continue;
    const date = dateInPeriod(period, template.dayOfMonth);
    if (date !== null) drafts.push(buildDraft(template, invoice, date));
  }
  return drafts;
}
