import { describe, expect, it } from "vitest";
import {
  generateInstallmentDrafts,
  installmentKey,
  installmentNumberForPeriod,
  installmentsBefore,
  isPlanActive,
  remainingInstallments,
} from "./installments";
import type { InstallmentPlan } from "./types";

const plan: InstallmentPlan = {
  id: "plan-1",
  description: "Notebook",
  amountCents: 25000,
  totalInstallments: 4,
  firstInvoiceStart: "2026-04-01",
  categoryId: "cat-tech",
  dayOfMonth: 10,
  priority: "normal",
};

const july = { start: "2026-07-01", end: "2026-07-31" };
const month = (start: string, end: string) => ({ start, end });

describe("installmentsBefore (ported from getPaidCount)", () => {
  it("counts 3 when the plan started 3 invoices ago (April, current July)", () => {
    expect(installmentsBefore({ ...plan, totalInstallments: 12 }, july)).toBe(3);
  });

  it("is 0 when the plan starts in the current invoice", () => {
    expect(installmentsBefore({ ...plan, firstInvoiceStart: "2026-07-01" }, july)).toBe(0);
  });

  it("is 0 when the plan starts in the future", () => {
    expect(installmentsBefore({ ...plan, firstInvoiceStart: "2026-09-01" }, july)).toBe(0);
  });

  it("handles the year boundary (December 2025 to July 2026 = 7)", () => {
    expect(installmentsBefore({ ...plan, firstInvoiceStart: "2025-12-01", totalInstallments: 12 }, july)).toBe(7);
  });

  it("never exceeds the total", () => {
    expect(installmentsBefore({ ...plan, firstInvoiceStart: "2024-01-01" }, july)).toBe(4);
  });
});

describe("remainingInstallments and isPlanActive (ported)", () => {
  it("subtracts the elapsed installments from the total", () => {
    expect(remainingInstallments(plan, july)).toBe(1);
    expect(isPlanActive(plan, july)).toBe(true);
  });

  it("is finished when every installment is behind us", () => {
    const august = month("2026-08-01", "2026-08-31");
    expect(remainingInstallments(plan, august)).toBe(0);
    expect(isPlanActive(plan, august)).toBe(false);
  });
});

describe("installmentNumberForPeriod", () => {
  it("numbers installments from 1 and stops after the last one", () => {
    expect(installmentNumberForPeriod(plan, month("2026-04-01", "2026-04-30"))).toBe(1);
    expect(installmentNumberForPeriod(plan, july)).toBe(4);
    expect(installmentNumberForPeriod(plan, month("2026-08-01", "2026-08-31"))).toBeNull();
    expect(installmentNumberForPeriod(plan, month("2026-03-01", "2026-03-31"))).toBeNull();
  });
});

describe("generateInstallmentDrafts", () => {
  const invoice = { id: "inv-jul", periodStart: "2026-07-01", periodEnd: "2026-07-31" };

  it("creates the installment that belongs to the invoice", () => {
    expect(generateInstallmentDrafts({ plans: [plan], invoice, existingKeys: new Set() })).toEqual([
      {
        kind: "expense",
        name: "Notebook (4/4)",
        amountCents: 25000,
        categoryId: "cat-tech",
        priority: "normal",
        date: "2026-07-10",
        availableFrom: null,
        invoiceId: "inv-jul",
        templateId: null,
        installmentPlanId: "plan-1",
        installmentNumber: 4,
      },
    ]);
  });

  it("is idempotent", () => {
    const existingKeys = new Set([installmentKey("plan-1", 4)]);
    expect(generateInstallmentDrafts({ plans: [plan], invoice, existingKeys })).toEqual([]);
  });

  it("generates nothing for invoices outside the plan", () => {
    const august = { id: "inv-ago", periodStart: "2026-08-01", periodEnd: "2026-08-31" };
    expect(generateInstallmentDrafts({ plans: [plan], invoice: august, existingKeys: new Set() })).toEqual([]);
  });

  it("works across a year boundary", () => {
    const longPlan = { ...plan, firstInvoiceStart: "2026-11-01", totalInstallments: 3 };
    const january = { id: "inv-jan", periodStart: "2027-01-01", periodEnd: "2027-01-31" };
    const [draft] = generateInstallmentDrafts({ plans: [longPlan], invoice: january, existingKeys: new Set() });
    expect(draft).toMatchObject({ installmentNumber: 3, date: "2027-01-10" });
  });
});
