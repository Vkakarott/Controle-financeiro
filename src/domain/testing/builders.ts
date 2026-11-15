import type { Expense, Income, Reservation } from "../types";

let sequence = 0;
const nextId = (prefix: string): string => `${prefix}-${++sequence}`;

export function makeExpense(overrides: Partial<Expense> = {}): Expense {
  return {
    id: nextId("exp"),
    name: "Despesa",
    amountCents: 10000,
    categoryId: null,
    availableFrom: null,
    dueDate: "2026-11-10",
    priority: "none",
    status: "pending",
    paidCents: null,
    paidAt: null,
    invoiceId: "inv-nov",
    templateId: null,
    installmentPlanId: null,
    installmentNumber: null,
    ...overrides,
  };
}

export function makePaidExpense(overrides: Partial<Expense> = {}): Expense {
  const amountCents = overrides.amountCents ?? 10000;
  return makeExpense({ status: "paid", paidCents: amountCents, paidAt: "2026-11-05", ...overrides });
}

export function makeIncome(overrides: Partial<Income> = {}): Income {
  return {
    id: nextId("inc"),
    name: "Entrada",
    amountCents: 100000,
    categoryId: null,
    expectedDate: "2026-11-05",
    status: "receivable",
    receivedCents: null,
    receivedAt: null,
    invoiceId: "inv-nov",
    templateId: null,
    ...overrides,
  };
}

export function makeReceivedIncome(overrides: Partial<Income> = {}): Income {
  const amountCents = overrides.amountCents ?? 100000;
  return makeIncome({ status: "received", receivedCents: amountCents, receivedAt: "2026-11-05", ...overrides });
}

export function makeReservation(expenseId: string, overrides: Partial<Reservation> = {}): Reservation {
  return { id: nextId("res"), expenseId, amountCents: 10000, status: "active", ...overrides };
}
