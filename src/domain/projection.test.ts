import { describe, expect, it } from "vitest";
import { projectInvoices, type ProjectionInput } from "./projection";
import { makeExpense, makeIncome, makePaidExpense, makeReceivedIncome } from "./testing/builders";
import type { InstallmentPlan, RecurringTemplate } from "./types";

const october = { id: "inv-out", periodStart: "2026-10-01", periodEnd: "2026-10-31" };
const november = { id: "inv-nov", periodStart: "2026-11-01", periodEnd: "2026-11-30" };
const december = { id: "inv-dez", periodStart: "2026-12-01", periodEnd: "2026-12-31" };

const base: ProjectionInput = {
  today: "2026-11-10",
  invoiceStartDay: 1,
  realBalanceCents: 100000,
  invoices: [november],
  incomes: [],
  expenses: [],
  templates: [],
  plans: [],
  count: 1,
};

const rent: RecurringTemplate = {
  id: "tpl-rent",
  kind: "expense",
  name: "Aluguel",
  amountCents: 150000,
  categoryId: null,
  dayOfMonth: 5,
  priority: "none",
  availableDaysBeforeDue: null,
  startDate: null,
  months: null,
};

const salary: RecurringTemplate = { ...rent, id: "tpl-salary", kind: "income", name: "Salário", amountCents: 400000, dayOfMonth: 1 };

describe("projectInvoices", () => {
  it("projects the current invoice from the real balance", () => {
    const rows = projectInvoices({
      ...base,
      incomes: [makeIncome({ amountCents: 500000 })],
      expenses: [makeExpense({ amountCents: 200000 })],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      invoiceId: "inv-nov",
      status: "open",
      expectedIncomeCents: 500000,
      expectedExpenseCents: 200000,
      netCents: 300000,
      endingBalanceCents: 400000,
      belowZero: false,
    });
  });

  it("ignores what is already received or paid (it is part of the real balance)", () => {
    const rows = projectInvoices({
      ...base,
      incomes: [makeReceivedIncome({ amountCents: 999 })],
      expenses: [makePaidExpense({ amountCents: 999 })],
    });
    expect(rows[0]).toMatchObject({ expectedIncomeCents: 0, expectedExpenseCents: 0, endingBalanceCents: 100000 });
  });

  it("creates future invoices that do not exist yet, filled by recurring entries, and accumulates the balance", () => {
    const rows = projectInvoices({ ...base, templates: [rent, salary], count: 3 });
    expect(rows.map((r) => [r.label, r.invoiceId, r.endingBalanceCents])).toEqual([
      ["2026-11", "inv-nov", 100000 + 400000 - 150000],
      ["2026-12", null, 100000 + 2 * (400000 - 150000)],
      ["2027-01", null, 100000 + 3 * (400000 - 150000)],
    ]);
  });

  it("does not count a recurring entry twice when it is already materialized", () => {
    const materialized = makeExpense({ templateId: "tpl-rent", amountCents: 150000, invoiceId: "inv-nov" });
    const rows = projectInvoices({ ...base, templates: [rent], expenses: [materialized] });
    expect(rows[0].expectedExpenseCents).toBe(150000);
  });

  it("still counts a materialized recurring entry as already settled if it was paid", () => {
    const paid = makePaidExpense({ templateId: "tpl-rent", amountCents: 150000, invoiceId: "inv-nov" });
    const rows = projectInvoices({ ...base, templates: [rent], expenses: [paid] });
    expect(rows[0].expectedExpenseCents).toBe(0);
  });

  it("places installments in the right future invoices and stops after the last one", () => {
    const plan: InstallmentPlan = {
      id: "plan-1",
      description: "Notebook",
      amountCents: 25000,
      totalInstallments: 2,
      firstInvoiceStart: "2026-11-01",
      categoryId: null,
      dayOfMonth: 10,
      priority: "none",
    };
    const rows = projectInvoices({ ...base, plans: [plan], count: 4 });
    expect(rows.map((r) => r.expectedExpenseCents)).toEqual([25000, 25000, 0, 0]);
  });

  it("starts with a closed invoice that still has pending items, and skips settled ones", () => {
    const rows = projectInvoices({
      ...base,
      invoices: [{ id: "inv-set", periodStart: "2026-09-01", periodEnd: "2026-09-30" }, october, november],
      expenses: [makeExpense({ invoiceId: "inv-out", amountCents: 70000 }), makePaidExpense({ invoiceId: "inv-set" })],
      realBalanceCents: 50000,
      count: 2,
    });
    expect(rows.map((r) => [r.label, r.status])).toEqual([
      ["2026-10", "closed"],
      ["2026-11", "open"],
      ["2026-12", "upcoming"],
    ]);
    expect(rows[0]).toMatchObject({ expectedExpenseCents: 70000, endingBalanceCents: -20000, belowZero: true });
    expect(rows[1].endingBalanceCents).toBe(-20000);
  });

  it("does not generate recurring entries for an already closed invoice", () => {
    const rows = projectInvoices({
      ...base,
      invoices: [october, november],
      templates: [rent],
      expenses: [makeExpense({ invoiceId: "inv-out", amountCents: 1000 })],
    });
    expect(rows[0]).toMatchObject({ label: "2026-10", expectedExpenseCents: 1000 });
  });

  it("uses an existing future invoice with its entries instead of a virtual one", () => {
    const rows = projectInvoices({
      ...base,
      invoices: [november, december],
      incomes: [makeIncome({ invoiceId: "inv-dez", amountCents: 80000, expectedDate: "2026-12-05" })],
      count: 2,
    });
    expect(rows[1]).toMatchObject({ invoiceId: "inv-dez", expectedIncomeCents: 80000 });
  });

  it("counts a late receivable income (expected date in the past) as still expected", () => {
    const late = makeIncome({ amountCents: 30000, expectedDate: "2026-11-02" });
    expect(projectInvoices({ ...base, incomes: [late] })[0].expectedIncomeCents).toBe(30000);
  });

  it("follows a configurable start day, with the current invoice spanning two months", () => {
    const rows = projectInvoices({
      ...base,
      today: "2026-11-20",
      invoiceStartDay: 15,
      invoices: [],
      templates: [{ ...rent, dayOfMonth: 20 }],
      count: 2,
    });
    expect(rows.map((r) => [r.periodStart, r.periodEnd, r.expectedExpenseCents])).toEqual([
      ["2026-11-15", "2026-12-14", 150000],
      ["2026-12-15", "2027-01-14", 150000],
    ]);
  });

  it("crosses the year boundary", () => {
    const rows = projectInvoices({ ...base, today: "2026-12-15", invoices: [], count: 2 });
    expect(rows.map((r) => r.label)).toEqual(["2026-12", "2027-01"]);
  });

  it("flags the first invoice that ends below zero", () => {
    const rows = projectInvoices({ ...base, templates: [rent], realBalanceCents: 200000, count: 3 });
    expect(rows.map((r) => r.belowZero)).toEqual([false, true, true]);
  });
});
