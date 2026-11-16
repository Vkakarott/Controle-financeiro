import { describe, expect, it } from "vitest";
import type { Expense, Income } from "./types";
import {
  checkInvoiceMove,
  checkPayableToday,
  validateExpenseInput,
  validateIncomeInput,
  validateInvoices,
  validatePayment,
  validateReceipt,
} from "./validation";

const expenseInput = { name: " Aluguel ", amountCents: 150000, dueDate: "2026-11-05", invoiceId: "inv-1" };

const expense: Expense = {
  id: "e1",
  name: "Wi-Fi",
  amountCents: 10000,
  categoryId: null,
  availableFrom: null,
  dueDate: "2026-11-10",
  priority: "none",
  status: "pending",
  paidCents: null,
  paidAt: null,
  invoiceId: "inv-1",
  templateId: null,
  installmentPlanId: null,
  installmentNumber: null,
};

const income: Income = {
  id: "i1",
  name: "Salário",
  amountCents: 500000,
  categoryId: null,
  expectedDate: "2026-11-01",
  status: "receivable",
  receivedCents: null,
  receivedAt: null,
  invoiceId: "inv-1",
  templateId: null,
};

function errorCode(result: { ok: boolean; error?: { code: string } }): string | undefined {
  return result.ok ? undefined : result.error?.code;
}

describe("validateExpenseInput", () => {
  it("normalizes a valid expense and applies defaults", () => {
    const result = validateExpenseInput(expenseInput);
    expect(result).toEqual({
      ok: true,
      value: { ...expenseInput, name: "Aluguel", categoryId: null, availableFrom: null, priority: "none" },
    });
  });

  it.each([
    [{ name: "  " }, "name_required"],
    [{ amountCents: 0 }, "invalid_amount"],
    [{ amountCents: -5 }, "invalid_amount"],
    [{ amountCents: 10.5 }, "invalid_amount"],
    [{ dueDate: "2026-02-30" }, "invalid_due_date"],
    [{ availableFrom: "2026-11-06" }, "available_after_due"],
    [{ availableFrom: "nope" }, "invalid_available_from"],
    [{ priority: "urgent" as never }, "invalid_priority"],
    [{ invoiceId: "" }, "invoice_required"],
  ])("rejects %j", (override, code) => {
    expect(errorCode(validateExpenseInput({ ...expenseInput, ...override }))).toBe(code);
  });

  it("accepts availableFrom equal to the due date", () => {
    expect(validateExpenseInput({ ...expenseInput, availableFrom: "2026-11-05" }).ok).toBe(true);
  });
});

describe("validateIncomeInput", () => {
  const base = { name: "Salário", amountCents: 100, expectedDate: "2026-11-01", invoiceId: "inv-1" };

  it("accepts a valid income", () => {
    expect(validateIncomeInput(base).ok).toBe(true);
  });

  it("rejects bad amount, date and missing invoice", () => {
    expect(errorCode(validateIncomeInput({ ...base, amountCents: 0 }))).toBe("invalid_amount");
    expect(errorCode(validateIncomeInput({ ...base, expectedDate: "x" }))).toBe("invalid_expected_date");
    expect(errorCode(validateIncomeInput({ ...base, invoiceId: "" }))).toBe("invoice_required");
  });
});

describe("validatePayment and validateReceipt", () => {
  it("refuse a payment or receipt dated after today, and accept today", () => {
    expect(errorCode(validatePayment(expense, 10000, "2026-11-16", "2026-11-15"))).toBe("future_paid_at");
    expect(validatePayment(expense, 10000, "2026-11-15", "2026-11-15").ok).toBe(true);
    expect(errorCode(validateReceipt(income, 100000, "2026-11-16", "2026-11-15"))).toBe("future_received_at");
    expect(validateReceipt(income, 100000, "2026-11-15", "2026-11-15").ok).toBe(true);
  });

  it("accepts paying a pending expense", () => {
    expect(validatePayment(expense, 10000, "2026-11-08", "2026-11-30").ok).toBe(true);
  });

  it("flags an already paid expense so the service can answer idempotently", () => {
    const paid = { ...expense, status: "paid" as const };
    expect(errorCode(validatePayment(paid, 10000, "2026-11-08", "2026-11-30"))).toBe("already_paid");
  });

  it("rejects non-positive payments and bad dates", () => {
    expect(errorCode(validatePayment(expense, 0, "2026-11-08", "2026-11-30"))).toBe("invalid_paid_amount");
    expect(errorCode(validatePayment(expense, 100, "2026-13-08", "2026-11-30"))).toBe("invalid_paid_at");
  });

  it("validates receipts the same way", () => {
    expect(validateReceipt(income, 100000, "2026-11-05", "2026-11-30").ok).toBe(true);
    expect(errorCode(validateReceipt({ ...income, status: "received" }, 1, "2026-11-05", "2026-11-30"))).toBe("already_received");
    expect(errorCode(validateReceipt(income, -1, "2026-11-05", "2026-11-30"))).toBe("invalid_received_amount");
  });
});

describe("checkPayableToday", () => {
  it("blocks expenses not yet released", () => {
    const locked = { ...expense, availableFrom: "2026-11-20" };
    expect(errorCode(checkPayableToday(locked, "2026-11-10"))).toBe("not_yet_available");
    const blocked = checkPayableToday(locked, "2026-11-10");
    if (!blocked.ok) expect(blocked.error.message).toMatch(/a partir de \d{2}\/\d{2}\/\d{4}\./);
    expect(checkPayableToday(locked, "2026-11-20").ok).toBe(true);
    expect(checkPayableToday(expense, "2026-11-10").ok).toBe(true);
  });
});

describe("validateInvoices", () => {
  it("accepts consecutive periods", () => {
    const invoices = [
      { id: "a", periodStart: "2026-11-01", periodEnd: "2026-11-30" },
      { id: "b", periodStart: "2026-12-01", periodEnd: "2026-12-31" },
    ];
    expect(validateInvoices(invoices).ok).toBe(true);
  });

  it("rejects overlaps and inverted periods", () => {
    expect(
      errorCode(
        validateInvoices([
          { id: "a", periodStart: "2026-11-01", periodEnd: "2026-11-30" },
          { id: "b", periodStart: "2026-11-30", periodEnd: "2026-12-31" },
        ]),
      ),
    ).toBe("overlapping_invoices");
    expect(errorCode(validateInvoices([{ id: "a", periodStart: "2026-11-30", periodEnd: "2026-11-01" }]))).toBe(
      "invalid_invoice_period",
    );
  });
});

describe("checkInvoiceMove", () => {
  const regular = { invoiceId: "inv-1", templateId: null, installmentPlanId: null };

  it("lets a regular entry move and any entry stay where it is", () => {
    expect(checkInvoiceMove(regular, "inv-2").ok).toBe(true);
    expect(checkInvoiceMove({ ...regular, templateId: "t1" }, undefined).ok).toBe(true);
    expect(checkInvoiceMove({ ...regular, templateId: "t1" }, "inv-1").ok).toBe(true);
  });

  it("refuses to move an entry generated by a template or an installment plan", () => {
    expect(checkInvoiceMove({ ...regular, templateId: "t1" }, "inv-2")).toMatchObject({ ok: false, error: { code: "generated_entry_move" } });
    expect(checkInvoiceMove({ ...regular, installmentPlanId: "p1" }, "inv-2")).toMatchObject({ ok: false, error: { code: "generated_entry_move" } });
  });
});
