import type {
  Expense as ExpenseRow,
  Income as IncomeRow,
  InstallmentPlan as PlanRow,
  Invoice as InvoiceRow,
  RecurringTemplate as TemplateRow,
  Reservation as ReservationRow,
} from "@/generated/prisma/client";
import type { IsoDate } from "@/domain/date";
import type {
  Expense,
  Income,
  InstallmentPlan,
  Invoice,
  RecurringTemplate,
  Reservation,
} from "@/domain/types";

// Postgres DATE columns come back as Date at UTC midnight; the domain only knows "YYYY-MM-DD".
export const toIso = (date: Date): IsoDate => date.toISOString().slice(0, 10);
export const toIsoOrNull = (date: Date | null): IsoDate | null => (date ? toIso(date) : null);
export const fromIso = (iso: IsoDate): Date => new Date(`${iso}T00:00:00.000Z`);
export const fromIsoOrNull = (iso: IsoDate | null | undefined): Date | null => (iso ? fromIso(iso) : null);

export function toDomainInvoice(row: InvoiceRow): Invoice {
  return { id: row.id, periodStart: toIso(row.periodStart), periodEnd: toIso(row.periodEnd) };
}

export function toDomainExpense(row: ExpenseRow): Expense {
  return {
    id: row.id,
    name: row.name,
    amountCents: row.amountCents,
    categoryId: row.categoryId,
    availableFrom: toIsoOrNull(row.availableFrom),
    dueDate: toIso(row.dueDate),
    priority: row.priority,
    status: row.status,
    paidCents: row.paidCents,
    paidAt: toIsoOrNull(row.paidAt),
    invoiceId: row.invoiceId,
    templateId: row.templateId,
    installmentPlanId: row.installmentPlanId,
    installmentNumber: row.installmentNumber,
  };
}

export function toDomainIncome(row: IncomeRow): Income {
  return {
    id: row.id,
    name: row.name,
    amountCents: row.amountCents,
    categoryId: row.categoryId,
    expectedDate: toIso(row.expectedDate),
    status: row.status,
    receivedCents: row.receivedCents,
    receivedAt: toIsoOrNull(row.receivedAt),
    invoiceId: row.invoiceId,
    templateId: row.templateId,
  };
}

export function toDomainReservation(row: ReservationRow): Reservation {
  return { id: row.id, expenseId: row.expenseId, amountCents: row.amountCents, status: row.status };
}

export function toDomainTemplate(row: TemplateRow): RecurringTemplate {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    amountCents: row.amountCents,
    categoryId: row.categoryId,
    dayOfMonth: row.dayOfMonth,
    priority: row.priority,
    availableDaysBeforeDue: row.availableDaysBeforeDue,
    startDate: toIsoOrNull(row.startDate),
    months: row.months,
  };
}

export function toDomainPlan(row: PlanRow): InstallmentPlan {
  return {
    id: row.id,
    description: row.description,
    amountCents: row.amountCents,
    totalInstallments: row.totalInstallments,
    firstInvoiceStart: toIso(row.firstInvoiceStart),
    categoryId: row.categoryId,
    dayOfMonth: row.dayOfMonth,
    priority: row.priority,
  };
}
