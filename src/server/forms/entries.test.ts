import { describe, expect, it } from "vitest";
import { parseExpenseCreate, parseExpenseUpdate, parseIncomeCreate, parseIncomeUpdate, parsePayment, parseReceipt } from "./entries";
import { formOf } from "./test-form";

const expense = { name: "Luz", amount: "120,50", dueDate: "2026-11-20", availableFrom: "", priority: "high", categoryId: "", invoiceId: "" };

describe("expense forms", () => {
  it("parses a new expense; empty optional fields become null or undefined", () => {
    expect(parseExpenseCreate(formOf(expense))).toEqual({
      ok: true,
      value: { name: "Luz", amountCents: 12_050, dueDate: "2026-11-20", availableFrom: null, priority: "high", categoryId: null, invoiceId: undefined },
    });
    expect(parseExpenseCreate(formOf({ ...expense, invoiceId: "inv1", categoryId: "c1" }))).toMatchObject({ value: { invoiceId: "inv1", categoryId: "c1" } });
    expect(parseExpenseCreate(formOf({ ...expense, amount: "" }))).toMatchObject({ ok: false, error: { message: "Informe o valor." } });
  });

  it("sends category and invoice in an update only when they changed", () => {
    const same = formOf({ ...expense, id: "e1", categoryId: "c1", originalCategoryId: "c1", invoiceId: "inv1", originalInvoiceId: "inv1" });
    expect(parseExpenseUpdate(same)).toMatchObject({ ok: true, value: { id: "e1", changes: { categoryId: undefined, invoiceId: undefined } } });

    const changed = formOf({ ...expense, id: "e1", categoryId: "", originalCategoryId: "c1", invoiceId: "inv2", originalInvoiceId: "inv1" });
    expect(parseExpenseUpdate(changed)).toMatchObject({ ok: true, value: { changes: { categoryId: null, invoiceId: "inv2" } } });
  });

  it("parses a payment with an optional amount and the force flag", () => {
    expect(parsePayment(formOf({ id: "e1", paidAt: "2026-11-15", paidAmount: "" }))).toEqual({
      ok: true,
      value: { expenseId: "e1", paidAt: "2026-11-15", paidCents: undefined, force: false },
    });
    expect(parsePayment(formOf({ id: "e1", paidAt: "2026-11-15", paidAmount: "100", force: "on" }))).toMatchObject({ value: { paidCents: 10_000, force: true } });
  });
});

describe("income forms", () => {
  const income = { name: "Salário", amount: "5.000", expectedDate: "2026-11-05", categoryId: "", invoiceId: "" };

  it("parses new and updated incomes", () => {
    expect(parseIncomeCreate(formOf(income))).toEqual({
      ok: true,
      value: { name: "Salário", amountCents: 500_000, expectedDate: "2026-11-05", categoryId: null, invoiceId: undefined },
    });
    expect(parseIncomeUpdate(formOf({ ...income, id: "i1", originalCategoryId: "" }))).toMatchObject({ value: { id: "i1", changes: { categoryId: undefined } } });
  });

  it("parses a receipt", () => {
    expect(parseReceipt(formOf({ id: "i1", receivedAt: "2026-11-05", receivedAmount: "4.800,00" }))).toEqual({
      ok: true,
      value: { incomeId: "i1", receivedAt: "2026-11-05", receivedCents: 480_000 },
    });
  });
});

describe("amounts too large in the paid and received fields", () => {
  it("are reported as too large, not as invalid", () => {
    expect(parsePayment(formOf({ id: "e1", paidAt: "2026-11-15", paidAmount: "99.999.999,99" }))).toMatchObject({ ok: false, error: { code: "amount_too_large" } });
    expect(parseReceipt(formOf({ id: "i1", receivedAt: "2026-11-05", receivedAmount: "99.999.999,99" }))).toMatchObject({ ok: false, error: { code: "amount_too_large" } });
    expect(parsePayment(formOf({ id: "e1", paidAt: "2026-11-15", paidAmount: "abc" }))).toMatchObject({ ok: false, error: { code: "invalid_amount" } });
  });
});
