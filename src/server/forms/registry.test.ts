import { describe, expect, it } from "vitest";
import { parseCategoryName, parseCategoryRename, parsePlanCreate, parsePlanUpdate, parseTemplateCreate, parseTemplateUpdate } from "./registry";
import { formOf } from "./test-form";

describe("category forms", () => {
  it("parses create and rename", () => {
    expect(parseCategoryName(formOf({ name: " Casa " }))).toEqual({ ok: true, value: { name: "Casa" } });
    expect(parseCategoryRename(formOf({ id: "c1", name: "Lar" }))).toEqual({ ok: true, value: { id: "c1", input: { name: "Lar" } } });
    expect(parseCategoryName(formOf({ name: "" }))).toMatchObject({ ok: false });
  });
});

describe("template forms", () => {
  const base = { name: "Internet", amount: "100", dayOfMonth: "10", priority: "high", availableDaysBeforeDue: "3", startDate: "", months: "", categoryId: "" };

  it("parses an expense template with every field", () => {
    expect(parseTemplateCreate(formOf({ ...base, kind: "expense" }))).toEqual({
      ok: true,
      value: { kind: "expense", name: "Internet", amountCents: 10_000, dayOfMonth: 10, priority: "high", availableDaysBeforeDue: 3, startDate: null, months: null, categoryId: null },
    });
  });

  it("drops expense-only fields from an income template", () => {
    expect(parseTemplateCreate(formOf({ ...base, kind: "income" }))).toMatchObject({ value: { kind: "income", priority: undefined, availableDaysBeforeDue: null } });
  });

  it("refuses a missing or unknown kind instead of reading it as an expense", () => {
    expect(parseTemplateCreate(formOf({ ...base, kind: "transfer" }))).toMatchObject({ ok: false, error: { code: "invalid_kind" } });
    expect(parseTemplateCreate(formOf(base))).toMatchObject({ ok: false, error: { code: "invalid_kind" } });
    expect(parseTemplateUpdate(formOf({ ...base, id: "t1", kind: "x" }))).toMatchObject({ ok: false, error: { code: "invalid_kind" } });
  });

  it("parses an update; a cleared limit becomes null and an unchanged category is not sent", () => {
    const form = formOf({ ...base, id: "t1", kind: "expense", startDate: "", months: "", categoryId: "c1", originalCategoryId: "c1" });
    expect(parseTemplateUpdate(form)).toMatchObject({ ok: true, value: { id: "t1", changes: { startDate: null, months: null, categoryId: undefined } } });
  });
});

describe("plan forms", () => {
  const base = { description: "Geladeira", amount: "300", totalInstallments: "10", priority: "none", firstDueDate: "2026-11-20", dayOfMonth: "", categoryId: "", invoiceId: "" };

  it("parses a new plan; an empty day comes from the first due date", () => {
    expect(parsePlanCreate(formOf(base))).toEqual({
      ok: true,
      value: { description: "Geladeira", amountCents: 30_000, totalInstallments: 10, priority: "none", firstDueDate: "2026-11-20", dayOfMonth: undefined, categoryId: null, invoiceId: undefined },
    });
    expect(parsePlanCreate(formOf({ ...base, totalInstallments: "dez" }))).toMatchObject({ ok: false, error: { code: "invalid_number" } });
  });

  it("parses an update", () => {
    expect(parsePlanUpdate(formOf({ ...base, id: "p1", dayOfMonth: "15", originalCategoryId: "" }))).toMatchObject({
      ok: true,
      value: { id: "p1", changes: { dayOfMonth: 15, totalInstallments: 10, categoryId: undefined } },
    });
  });
});
