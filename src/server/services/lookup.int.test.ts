import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestPrisma, resetWithUser, testUserDb } from "@/server/testing/db";
import { createCategory } from "./categories";
import { createExpense, deleteExpense, payExpense } from "./expenses";
import { createIncome } from "./incomes";
import { createInstallmentPlan } from "./installment-plans";
import { candidatesOf, resolveCategory, resolveExpense, resolveIncome, resolvePlan, resolveTemplate } from "./lookup";
import { createRecurringTemplate } from "./recurring-templates";

const root = createTestPrisma();
const prisma = testUserDb(root);

beforeEach(async () => {
  await resetWithUser(root);
});

afterAll(async () => {
  await root.$disconnect();
});

async function expense(key: string, name: string, dueDate: string): Promise<string> {
  const created = await createExpense(prisma, key, { name, amountCents: 10_000, dueDate });
  if (!created.ok) throw new Error(created.error.code);
  return created.value.value.id;
}

describe("resolveExpense", () => {
  it("resolves by id or by a loosely typed name", async () => {
    const wifi = await expense("e1", "Wi-Fi", "2026-11-10");
    await expense("e2", "Aluguel", "2026-11-05");

    expect(await resolveExpense(prisma, { id: wifi })).toMatchObject({ ok: true, value: { id: wifi, name: "Wi-Fi" } });
    expect(await resolveExpense(prisma, { name: "wifi" })).toMatchObject({ ok: true, value: { id: wifi } });
    expect(await resolveExpense(prisma, { id: "nope" })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await resolveExpense(prisma, {})).toMatchObject({ ok: false, error: { code: "reference_required" } });
  });

  it("returns candidates instead of guessing, and narrows by status or invoice", async () => {
    const november = await expense("e1", "Internet", "2026-11-10");
    const december = await expense("e2", "Internet", "2026-12-10");

    const ambiguous = await resolveExpense(prisma, { name: "internet" });
    expect(ambiguous).toMatchObject({ ok: false, error: { code: "ambiguous" } });
    expect(!ambiguous.ok && candidatesOf(ambiguous.error)).toEqual([
      { id: november, label: "Internet — R$ 100,00 — vence 10/11/2026" },
      { id: december, label: "Internet — R$ 100,00 — vence 10/12/2026" },
    ]);

    await payExpense(prisma, "p1", { expenseId: november, paidAt: "2026-11-10" }, "2026-12-31");
    expect(await resolveExpense(prisma, { name: "internet" }, { pendingOnly: true })).toMatchObject({ ok: true, value: { id: december } });
    const invoiceId = (await prisma.expense.findUniqueOrThrow({ where: { id: november } })).invoiceId;
    expect(await resolveExpense(prisma, { name: "internet" }, { invoiceId })).toMatchObject({ ok: true, value: { id: november } });
  });

  it("refuses an id sent with the name of something else", async () => {
    const wifi = await expense("e1", "Wi-Fi", "2026-11-10");
    await expense("e2", "Luz", "2026-11-10");

    const conflict = await resolveExpense(prisma, { id: wifi, name: "luz" });
    expect(conflict).toMatchObject({ ok: false, error: { code: "reference_conflict" } });
    expect(!conflict.ok && candidatesOf(conflict.error)).toEqual([{ id: wifi, label: "Wi-Fi — R$ 100,00 — vence 10/11/2026" }]);
    expect(await resolveExpense(prisma, { id: wifi, name: "wifi" })).toMatchObject({ ok: true, value: { id: wifi } });
  });

  it("refuses an id sent with a name that only partly matches it", async () => {
    await expense("e1", "Internet", "2026-11-10");
    const house = await expense("e2", "Internet Casa", "2026-11-10");

    expect(await resolveExpense(prisma, { id: house, name: "Internet" })).toMatchObject({ ok: false, error: { code: "reference_conflict" } });
    expect(await resolveExpense(prisma, { id: house, name: "internet-casa" })).toMatchObject({ ok: true, value: { id: house } });
  });

  it("applies the invoice and status filters to id lookups too", async () => {
    const november = await expense("e1", "Internet", "2026-11-10");
    const december = await expense("e2", "Internet", "2026-12-10");
    const decemberInvoice = (await prisma.expense.findUniqueOrThrow({ where: { id: december } })).invoiceId;

    expect(await resolveExpense(prisma, { id: november }, { invoiceId: decemberInvoice })).toMatchObject({ ok: false, error: { code: "not_found" } });
    await payExpense(prisma, "p1", { expenseId: november, paidAt: "2026-11-10" }, "2026-12-31");
    expect(await resolveExpense(prisma, { id: november }, { pendingOnly: true })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await resolveExpense(prisma, { id: november })).toMatchObject({ ok: true });
  });

  it("ignores deleted expenses", async () => {
    const id = await expense("e1", "Luz", "2026-11-10");
    await deleteExpense(prisma, "d1", id);
    expect(await resolveExpense(prisma, { name: "luz" })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await resolveExpense(prisma, { id })).toMatchObject({ ok: false, error: { code: "not_found" } });
  });
});

describe("other resolvers", () => {
  it("resolve incomes, categories, templates and plans by name", async () => {
    await createIncome(prisma, "i1", { name: "Salário", amountCents: 500_000, expectedDate: "2026-11-05" });
    await createCategory(prisma, "c1", { name: "Alimentação" });
    await createRecurringTemplate(prisma, "t1", { kind: "expense", name: "Academia", amountCents: 9_000, dayOfMonth: 5 });
    await createInstallmentPlan(prisma, "p1", { description: "Geladeira", amountCents: 30_000, totalInstallments: 10, firstDueDate: "2026-11-20" });

    expect(await resolveIncome(prisma, { name: "salario" }, { pendingOnly: true })).toMatchObject({ ok: true, value: { name: "Salário" } });
    expect(await resolveCategory(prisma, { name: "alimentacao" })).toMatchObject({ ok: true, value: { name: "Alimentação" } });
    expect(await resolveTemplate(prisma, { name: "academia" })).toMatchObject({ ok: true, value: { name: "Academia" } });
    expect(await resolvePlan(prisma, { name: "geladeira" })).toMatchObject({ ok: true, value: { description: "Geladeira" } });
  });
});
