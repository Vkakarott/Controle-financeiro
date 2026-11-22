import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestPrisma, resetWithUser, testUserDb } from "@/server/testing/db";
import { ensureInvoices } from "./ensure-invoices";
import { createExpense, deleteExpense, updateExpense } from "./expenses";
import { updateIncome } from "./incomes";
import { setInvoiceStartDay } from "./settings";

const root = createTestPrisma();
const prisma = testUserDb(root);
const day = (iso: string): Date => new Date(`${iso}T00:00:00Z`);
const iso = (date: Date | null): string | undefined => date?.toISOString().slice(0, 10);

beforeEach(async () => {
  await resetWithUser(root);
});

afterAll(async () => {
  await root.$disconnect();
});

async function ensure(today: string) {
  const result = await ensureInvoices(prisma, today);
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}

const internet = { kind: "expense" as const, name: "Internet", amountCents: 12_000, dayOfMonth: 5, availableDaysBeforeDue: 3 };

describe("ensureInvoices", () => {
  it("rolls back every invoice created on the way when today is too far ahead", async () => {
    await ensure("2020-01-15");
    const events = await prisma.ledgerEvent.count();

    expect(await ensureInvoices(prisma, "2026-11-15")).toMatchObject({ ok: false, error: { code: "date_too_far" } });
    expect(await prisma.invoice.count()).toBe(1);
    expect(await prisma.ledgerEvent.count()).toBe(events);
  });

  it("creates the invoice that contains today on the first access", async () => {
    const result = await ensure("2026-11-15");

    expect(result).toMatchObject({ createdInvoices: 1, createdEntries: 0 });
    const invoice = await prisma.invoice.findFirstOrThrow();
    expect([iso(invoice.periodStart), iso(invoice.periodEnd)]).toEqual(["2026-11-01", "2026-11-30"]);
  });

  it("changes nothing and logs nothing when everything already exists", async () => {
    await prisma.recurringTemplate.create({ data: internet });
    await ensure("2026-11-15");
    const events = await prisma.ledgerEvent.count();

    expect(await ensure("2026-11-20")).toMatchObject({ createdInvoices: 0, createdEntries: 0 });
    expect(await prisma.ledgerEvent.count()).toBe(events);
    expect(await prisma.expense.count()).toBe(1);
  });

  it("materializes recurring entries with their date and release date", async () => {
    await prisma.recurringTemplate.create({ data: internet });
    await prisma.recurringTemplate.create({
      data: { kind: "income", name: "Salário", amountCents: 500_000, dayOfMonth: 28 },
    });

    expect(await ensure("2026-11-15")).toMatchObject({ createdEntries: 2 });

    const expense = await prisma.expense.findFirstOrThrow();
    expect([expense.name, iso(expense.dueDate), iso(expense.availableFrom)]).toEqual(["Internet", "2026-11-05", "2026-11-02"]);
    expect(iso((await prisma.income.findFirstOrThrow()).expectedDate)).toBe("2026-11-28");
  });

  it("fills the gap when the app was not opened for months, without touching older invoices", async () => {
    await ensure("2026-08-10");
    await prisma.recurringTemplate.create({ data: internet });

    const result = await ensure("2026-11-15");

    expect(result.createdInvoices).toBe(3);
    const due = (await prisma.expense.findMany({ orderBy: { dueDate: "asc" } })).map((e) => iso(e.dueDate));
    expect(due).toEqual(["2026-09-05", "2026-10-05", "2026-11-05"]);
  });

  it("does not bring back a recurring entry the owner deleted", async () => {
    await prisma.recurringTemplate.create({ data: internet });
    await ensure("2026-11-15");
    const expense = await prisma.expense.findFirstOrThrow();
    await deleteExpense(prisma, "d1", expense.id);

    expect(await ensure("2026-11-16")).toMatchObject({ createdEntries: 0 });
    expect(await prisma.expense.count()).toBe(1);
  });

  it("creates each installment in its own invoice, once", async () => {
    await ensure("2026-11-15");
    await prisma.installmentPlan.create({
      data: { description: "Geladeira", amountCents: 30_000, totalInstallments: 3, firstInvoiceStart: day("2026-11-01"), dayOfMonth: 20 },
    });

    await ensure("2026-11-15");
    await ensure("2026-12-02");
    await ensure("2026-12-03");

    const rows = await prisma.expense.findMany({ orderBy: { installmentNumber: "asc" } });
    expect(rows.map((r) => [r.name, r.installmentNumber, iso(r.dueDate)])).toEqual([
      ["Geladeira (1/3)", 1, "2026-11-20"],
      ["Geladeira (2/3)", 2, "2026-12-20"],
    ]);
  });

  it("does not backfill a template created later into invoices that already passed", async () => {
    await ensure("2026-10-10");
    await prisma.recurringTemplate.create({ data: internet });

    await ensure("2026-11-10");

    expect((await prisma.expense.findMany()).map((e) => iso(e.dueDate))).toEqual(["2026-11-05"]);
  });

  it("does not duplicate entries the owner created in an invoice that already exists", async () => {
    await createExpense(prisma, "c1", { name: "Mercado", amountCents: 5_000, dueDate: "2026-12-05" });
    await prisma.recurringTemplate.create({ data: internet });

    await ensure("2026-12-01");

    expect(await prisma.expense.count({ where: { templateId: { not: null } } })).toBe(1);
    expect(await prisma.expense.count()).toBe(2);
  });

  it("uses the configured start day for the invoices it creates", async () => {
    await setInvoiceStartDay(prisma, "s1", 10);
    await ensure("2026-11-15");

    const invoice = await prisma.invoice.findFirstOrThrow();
    expect([iso(invoice.periodStart), iso(invoice.periodEnd)]).toEqual(["2026-11-10", "2026-12-09"]);
  });

  it("never lets a generated entry change invoice, so materialization cannot duplicate it", async () => {
    const template = await prisma.recurringTemplate.create({ data: internet });
    const salary = await prisma.recurringTemplate.create({ data: { kind: "income", name: "Salário", amountCents: 500_000, dayOfMonth: 5 } });
    await ensure("2026-11-15");
    const later = await createExpense(prisma, "e1", { name: "Seguro", amountCents: 1_000, dueDate: "2026-12-10" });
    if (!later.ok) throw new Error(later.error.code);
    const december = (await prisma.expense.findUniqueOrThrow({ where: { id: later.value.value.id } })).invoiceId;
    const expense = await prisma.expense.findFirstOrThrow({ where: { templateId: template.id } });
    const income = await prisma.income.findFirstOrThrow({ where: { templateId: salary.id } });

    expect(await updateExpense(prisma, "u1", expense.id, { invoiceId: december })).toMatchObject({ ok: false, error: { code: "generated_entry_move" } });
    expect(await updateIncome(prisma, "u2", income.id, { invoiceId: december })).toMatchObject({ ok: false, error: { code: "generated_entry_move" } });
    expect((await updateExpense(prisma, "u3", expense.id, { dueDate: "2026-11-20" })).ok).toBe(true);

    await ensure("2026-11-16");
    expect(await prisma.expense.count({ where: { templateId: template.id } })).toBe(1);
    expect(await prisma.income.count({ where: { templateId: salary.id } })).toBe(1);
  });
});
