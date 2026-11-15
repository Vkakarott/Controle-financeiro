import { describe, expect, it } from "vitest";
import { generateRecurringDrafts, templateAppliesToPeriod } from "./recurrence";
import type { RecurringTemplate } from "./types";

const november = { id: "inv-nov", periodStart: "2026-11-01", periodEnd: "2026-11-30" };

const rent: RecurringTemplate = {
  id: "tpl-rent",
  kind: "expense",
  name: "Aluguel",
  amountCents: 150000,
  categoryId: "cat-moradia",
  dayOfMonth: 5,
  priority: "high",
  availableDaysBeforeDue: null,
  startDate: null,
  months: null,
};

const salary: RecurringTemplate = { ...rent, id: "tpl-salary", kind: "income", name: "Salário", dayOfMonth: 1 };

const generate = (templates: RecurringTemplate[], existing: string[] = [], invoice = november) =>
  generateRecurringDrafts({ templates, invoice, existingTemplateIds: new Set(existing) });

describe("generateRecurringDrafts", () => {
  it("creates a draft attached to the invoice, with the date inside its period", () => {
    expect(generate([rent])).toEqual([
      {
        kind: "expense",
        name: "Aluguel",
        amountCents: 150000,
        categoryId: "cat-moradia",
        priority: "high",
        date: "2026-11-05",
        availableFrom: null,
        invoiceId: "inv-nov",
        templateId: "tpl-rent",
        installmentPlanId: null,
        installmentNumber: null,
      },
    ]);
  });

  it("is idempotent: templates already materialized in the invoice are skipped", () => {
    expect(generate([rent], ["tpl-rent"])).toEqual([]);
    const second = generate([rent, { ...rent, id: "tpl-net", name: "Internet" }], ["tpl-rent"]);
    expect(second.map((d) => d.name)).toEqual(["Internet"]);
  });

  it("generates incomes too, without a release date", () => {
    const [draft] = generate([{ ...salary, availableDaysBeforeDue: 3 }]);
    expect(draft).toMatchObject({ kind: "income", date: "2026-11-01", availableFrom: null });
  });

  it("derives the release date from the days-before-due setting", () => {
    const [draft] = generate([{ ...rent, availableDaysBeforeDue: 10 }]);
    expect(draft.availableFrom).toBe("2026-10-26");
  });

  it("clamps the day of month to short months", () => {
    const february = { id: "inv-fev", periodStart: "2026-02-01", periodEnd: "2026-02-28" };
    expect(generate([{ ...rent, dayOfMonth: 31 }], [], february)[0].date).toBe("2026-02-28");
  });

  it("places the day in the right month when the invoice spans two months", () => {
    const spanning = { id: "inv-15", periodStart: "2026-11-15", periodEnd: "2026-12-14" };
    const dates = generate([{ ...rent, dayOfMonth: 20 }, { ...rent, id: "b", dayOfMonth: 5 }], [], spanning).map((d) => d.date);
    expect(dates).toEqual(["2026-11-20", "2026-12-05"]);
  });

  it("skips a template whose day does not occur in a short transition period", () => {
    const short = { id: "inv-short", periodStart: "2026-12-15", periodEnd: "2026-12-31" };
    expect(generate([rent], [], short)).toEqual([]);
  });
});

describe("templateAppliesToPeriod", () => {
  const period = { start: "2026-11-01", end: "2026-11-30" };

  it("applies forever when there is no start date", () => {
    expect(templateAppliesToPeriod(rent, period)).toBe(true);
  });

  it("does not apply before the start month", () => {
    expect(templateAppliesToPeriod({ ...rent, startDate: "2026-12-01" }, period)).toBe(false);
    expect(templateAppliesToPeriod({ ...rent, startDate: "2026-11-20" }, period)).toBe(true);
  });

  it("stops after the configured number of months", () => {
    const limited = { ...rent, startDate: "2026-09-01", months: 3 };
    expect(templateAppliesToPeriod(limited, { start: "2026-09-01", end: "2026-09-30" })).toBe(true);
    expect(templateAppliesToPeriod(limited, { start: "2026-11-01", end: "2026-11-30" })).toBe(true);
    expect(templateAppliesToPeriod(limited, { start: "2026-12-01", end: "2026-12-31" })).toBe(false);
  });

  it("counts months across a year boundary", () => {
    const limited = { ...rent, startDate: "2026-11-01", months: 3 };
    expect(templateAppliesToPeriod(limited, { start: "2027-01-01", end: "2027-01-31" })).toBe(true);
    expect(templateAppliesToPeriod(limited, { start: "2027-02-01", end: "2027-02-28" })).toBe(false);
  });
});
