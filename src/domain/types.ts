import type { IsoDate } from "./date";
import type { Cents } from "./money";

export const PRIORITIES = ["high", "normal", "low", "none"] as const;
export type Priority = (typeof PRIORITIES)[number];

// Higher rank = more urgent. Priority is independent of the due date.
export const PRIORITY_RANK: Record<Priority, number> = { high: 3, normal: 2, low: 1, none: 0 };

export type ExpenseStatus = "pending" | "paid";
export type IncomeStatus = "receivable" | "received";
export type ReservationStatus = "active" | "released";

export interface Invoice {
  id: string;
  periodStart: IsoDate;
  periodEnd: IsoDate;
}

export interface Expense {
  id: string;
  name: string;
  amountCents: Cents;
  categoryId: string | null;
  availableFrom: IsoDate | null;
  dueDate: IsoDate;
  priority: Priority;
  status: ExpenseStatus;
  paidCents: Cents | null;
  paidAt: IsoDate | null;
  invoiceId: string;
  templateId: string | null;
  installmentPlanId: string | null;
  installmentNumber: number | null;
}

export interface Income {
  id: string;
  name: string;
  amountCents: Cents;
  categoryId: string | null;
  expectedDate: IsoDate;
  status: IncomeStatus;
  receivedCents: Cents | null;
  receivedAt: IsoDate | null;
  invoiceId: string;
  templateId: string | null;
}

export interface Reservation {
  id: string;
  expenseId: string;
  amountCents: Cents;
  status: ReservationStatus;
}

export interface BalanceAdjustment {
  date: IsoDate;
  deltaCents: Cents;
}

export interface RecurringTemplate {
  id: string;
  kind: "income" | "expense";
  name: string;
  amountCents: Cents;
  categoryId: string | null;
  dayOfMonth: number;
  priority: Priority;
  availableDaysBeforeDue: number | null;
  startDate: IsoDate | null;
  months: number | null;
}

export interface InstallmentPlan {
  id: string;
  description: string;
  amountCents: Cents;
  totalInstallments: number;
  firstInvoiceStart: IsoDate;
  categoryId: string | null;
  dayOfMonth: number;
  priority: Priority;
}
