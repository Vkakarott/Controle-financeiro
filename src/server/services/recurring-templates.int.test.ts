import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { TemplateInput } from "@/domain/schedule-validation";
import { createTestPrisma, resetWithUser, testUserDb } from "@/server/testing/db";
import { ensureInvoices } from "./ensure-invoices";
import { createRecurringTemplate, deleteRecurringTemplate, listRecurringTemplates, updateRecurringTemplate } from "./recurring-templates";

const root = createTestPrisma();
const prisma = testUserDb(root);

beforeEach(async () => {
  await resetWithUser(root);
});

afterAll(async () => {
  await root.$disconnect();
});

const internet: TemplateInput = { kind: "expense", name: "Internet", amountCents: 10_000, dayOfMonth: 10, availableDaysBeforeDue: 5 };

async function create(key: string, input: TemplateInput = internet): Promise<string> {
  const receipt = await createRecurringTemplate(prisma, key, input);
  if (!receipt.ok) throw new Error(receipt.error.message);
  return receipt.value.value.id;
}

async function ensure(today: string): Promise<void> {
  const result = await ensureInvoices(prisma, today);
  if (!result.ok) throw new Error(result.error.message);
}

describe("createRecurringTemplate", () => {
  it("creates the template, logs the event, and ensureInvoices materializes it", async () => {
    const id = await create("t1");
    expect((await prisma.ledgerEvent.findMany()).map((e) => e.type)).toEqual(["template.created"]);

    await ensure("2026-11-15");
    const expense = await prisma.expense.findFirstOrThrow({ where: { templateId: id } });
    expect(expense.dueDate.toISOString().slice(0, 10)).toBe("2026-11-10");
    expect(expense.availableFrom?.toISOString().slice(0, 10)).toBe("2026-11-05");
  });

  it("is idempotent and rejects invalid input or an unknown category without writing", async () => {
    const id = await create("t1");
    expect(await create("t1")).toBe(id);
    expect(await createRecurringTemplate(prisma, "t2", { ...internet, dayOfMonth: 0 })).toMatchObject({ ok: false, error: { code: "invalid_day_of_month" } });
    expect(await createRecurringTemplate(prisma, "t3", { ...internet, categoryId: "nope" })).toMatchObject({ ok: false, error: { code: "category_not_found" } });
    expect(await prisma.recurringTemplate.count()).toBe(1);
  });

  it("creates income templates", async () => {
    const id = await create("t1", { kind: "income", name: "Salário", amountCents: 500_000, dayOfMonth: 5 });
    await ensure("2026-11-15");
    expect(await prisma.income.count({ where: { templateId: id } })).toBe(1);
  });
});

describe("updateRecurringTemplate", () => {
  it("changes future entries only and keeps the kind", async () => {
    const id = await create("t1");
    await ensure("2026-11-15");
    const changes = { amountCents: 12_000, kind: "income" } as Parameters<typeof updateRecurringTemplate>[3];
    expect((await updateRecurringTemplate(prisma, "u1", id, changes)).ok).toBe(true);

    expect(await prisma.recurringTemplate.findUniqueOrThrow({ where: { id } })).toMatchObject({ kind: "expense", amountCents: 12_000 });
    expect((await prisma.expense.findFirstOrThrow({ where: { templateId: id } })).amountCents).toBe(10_000);
    await ensure("2026-12-15");
    const december = await prisma.expense.findFirstOrThrow({ where: { templateId: id, dueDate: new Date("2026-12-10") } });
    expect(december.amountCents).toBe(12_000);
  });

  it("revalidates the merged template", async () => {
    const id = await create("t1");
    expect(await updateRecurringTemplate(prisma, "u1", id, { months: 3 })).toMatchObject({ ok: false, error: { code: "months_requires_start" } });
    expect((await updateRecurringTemplate(prisma, "u2", id, { months: 3, startDate: "2026-11-01" })).ok).toBe(true);
    expect((await updateRecurringTemplate(prisma, "u3", id, { months: null, startDate: null })).ok).toBe(true);
    expect(await prisma.recurringTemplate.findUniqueOrThrow({ where: { id } })).toMatchObject({ months: null, startDate: null });
  });
});

describe("deleteRecurringTemplate", () => {
  it("stops future entries and keeps the ones already created", async () => {
    const id = await create("t1");
    await ensure("2026-11-15");
    expect((await deleteRecurringTemplate(prisma, "d1", id)).ok).toBe(true);
    expect(await deleteRecurringTemplate(prisma, "d2", id)).toMatchObject({ ok: false, error: { code: "template_not_found" } });
    expect(await updateRecurringTemplate(prisma, "u1", id, { name: "x" })).toMatchObject({ ok: false, error: { code: "template_not_found" } });

    await ensure("2026-12-15");
    expect(await prisma.expense.count({ where: { templateId: id } })).toBe(1);
  });
});

describe("listRecurringTemplates", () => {
  it("lists active templates, expenses first and by day", async () => {
    await create("t1", { ...internet, name: "Aluguel", dayOfMonth: 5 });
    await create("t2", { kind: "income", name: "Salário", amountCents: 1_000, dayOfMonth: 1 });
    const gone = await create("t3", { ...internet, name: "Antigo" });
    await create("t4");
    await deleteRecurringTemplate(prisma, "d1", gone);

    expect((await listRecurringTemplates(prisma)).map((t) => t.name)).toEqual(["Aluguel", "Internet", "Salário"]);
  });
});
