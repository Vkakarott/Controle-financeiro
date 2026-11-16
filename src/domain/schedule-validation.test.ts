import { describe, expect, it } from "vitest";
import { validateCategoryName, validatePlanInput, validateTemplateInput, type TemplateInput } from "./schedule-validation";

const template: TemplateInput = { kind: "expense", name: " Internet ", amountCents: 10_000, dayOfMonth: 10 };
const codeOf = (result: { ok: boolean; error?: { code: string } }) => (result.ok ? null : result.error?.code);

describe("validateTemplateInput", () => {
  it("trims the name and fills the defaults", () => {
    expect(validateTemplateInput(template)).toEqual({
      ok: true,
      value: { ...template, name: "Internet", categoryId: null, priority: "none", availableDaysBeforeDue: null, startDate: null, months: null },
    });
  });

  it.each([
    [{ kind: "other" as "income" }, "invalid_kind"],
    [{ name: "  " }, "name_required"],
    [{ amountCents: 0 }, "invalid_amount"],
    [{ dayOfMonth: 0 }, "invalid_day_of_month"],
    [{ dayOfMonth: 32 }, "invalid_day_of_month"],
    [{ dayOfMonth: 1.5 }, "invalid_day_of_month"],
    [{ priority: "urgent" as "high" }, "invalid_priority"],
    [{ availableDaysBeforeDue: -1 }, "invalid_available_days"],
    [{ startDate: "2026-02-30" }, "invalid_start_date"],
    [{ startDate: "2026-11-01", months: 0 }, "invalid_months"],
    [{ months: 3 }, "months_requires_start"],
  ])("rejects %o with %s", (overrides, code) => {
    expect(codeOf(validateTemplateInput({ ...template, ...overrides }))).toBe(code);
  });

  it("refuses expense-only fields on an income template", () => {
    const income: TemplateInput = { ...template, kind: "income" };
    expect(validateTemplateInput(income).ok).toBe(true);
    expect(codeOf(validateTemplateInput({ ...income, priority: "high" }))).toBe("expense_only_field");
    expect(codeOf(validateTemplateInput({ ...income, availableDaysBeforeDue: 3 }))).toBe("expense_only_field");
  });

  it("accepts a limited span with a start date", () => {
    expect(validateTemplateInput({ ...template, startDate: "2026-11-01", months: 12, availableDaysBeforeDue: 0 }).ok).toBe(true);
  });
});

describe("validatePlanInput", () => {
  const plan = { description: " Geladeira ", amountCents: 30_000, totalInstallments: 10, dayOfMonth: 15 };

  it("trims the description and fills the defaults", () => {
    expect(validatePlanInput(plan)).toEqual({ ok: true, value: { ...plan, description: "Geladeira", categoryId: null, priority: "none" } });
  });

  it.each([
    [{ description: "" }, "name_required"],
    [{ amountCents: -1 }, "invalid_amount"],
    [{ totalInstallments: 0 }, "invalid_installments"],
    [{ totalInstallments: 2.5 }, "invalid_installments"],
    [{ dayOfMonth: 40 }, "invalid_day_of_month"],
  ])("rejects %o with %s", (overrides, code) => {
    expect(codeOf(validatePlanInput({ ...plan, ...overrides }))).toBe(code);
  });
});

describe("validateCategoryName", () => {
  it("trims the name and rejects a blank one", () => {
    expect(validateCategoryName("  Casa ")).toEqual({ ok: true, value: "Casa" });
    expect(codeOf(validateCategoryName("   "))).toBe("name_required");
  });
});
