import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestPrisma, resetWithUser, testUserDb } from "@/server/testing/db";
import { ensureInvoices } from "./ensure-invoices";
import { createInstallmentPlan, deleteInstallmentPlan, listInstallmentPlans, updateInstallmentPlan, type CreatePlanInput } from "./installment-plans";
import { setInvoiceStartDay } from "./settings";

const root = createTestPrisma();
const prisma = testUserDb(root);

beforeEach(async () => {
  await resetWithUser(root);
});

afterAll(async () => {
  await root.$disconnect();
});

const fridge: CreatePlanInput = { description: "Geladeira", amountCents: 30_000, totalInstallments: 3, firstDueDate: "2026-11-20" };

async function create(key: string, input: CreatePlanInput = fridge): Promise<string> {
  const receipt = await createInstallmentPlan(prisma, key, input);
  if (!receipt.ok) throw new Error(receipt.error.message);
  return receipt.value.value.id;
}

async function ensure(today: string): Promise<void> {
  const result = await ensureInvoices(prisma, today);
  if (!result.ok) throw new Error(result.error.message);
}

const iso = (date: Date) => date.toISOString().slice(0, 10);

describe("createInstallmentPlan", () => {
  it("starts at the invoice of the first due date, defaults the day, and creates no invoice", async () => {
    const id = await create("p1");
    const plan = await prisma.installmentPlan.findUniqueOrThrow({ where: { id } });

    expect(iso(plan.firstInvoiceStart)).toBe("2026-11-01");
    expect(plan.dayOfMonth).toBe(20);
    expect(await prisma.invoice.count()).toBe(0);
    expect((await prisma.ledgerEvent.findMany()).map((e) => e.type)).toEqual(["plan.created"]);
  });

  it("uses the invoice that already contains the date, or the explicit one", async () => {
    await setInvoiceStartDay(prisma, "s1", 10);
    await ensure("2026-11-15");
    const invoice = await prisma.invoice.findFirstOrThrow();

    const byDate = await create("p1", { ...fridge, firstDueDate: "2026-12-05" });
    expect(iso((await prisma.installmentPlan.findUniqueOrThrow({ where: { id: byDate } })).firstInvoiceStart)).toBe("2026-11-10");
    const explicit = await create("p2", { ...fridge, firstDueDate: "2026-12-20", invoiceId: invoice.id });
    expect(iso((await prisma.installmentPlan.findUniqueOrThrow({ where: { id: explicit } })).firstInvoiceStart)).toBe("2026-11-10");
  });

  it("rejects invalid input, an unknown invoice or category without writing", async () => {
    expect(await createInstallmentPlan(prisma, "p1", { ...fridge, firstDueDate: "2026-13-01" })).toMatchObject({ ok: false, error: { code: "invalid_first_due_date" } });
    expect(await createInstallmentPlan(prisma, "p2", { ...fridge, totalInstallments: 0 })).toMatchObject({ ok: false, error: { code: "invalid_installments" } });
    expect(await createInstallmentPlan(prisma, "p3", { ...fridge, invoiceId: "nope" })).toMatchObject({ ok: false, error: { code: "invoice_not_found" } });
    expect(await createInstallmentPlan(prisma, "p4", { ...fridge, categoryId: "nope" })).toMatchObject({ ok: false, error: { code: "category_not_found" } });
    expect(await prisma.installmentPlan.count()).toBe(0);
  });

  it("does not backfill installments of past invoices", async () => {
    const id = await create("p1", { ...fridge, firstDueDate: "2026-10-20" });
    await ensure("2026-11-15");
    const installments = await prisma.expense.findMany({ where: { installmentPlanId: id } });
    expect(installments.map((e) => [e.installmentNumber, e.name])).toEqual([[2, "Geladeira (2/3)"]]);
  });
});

describe("updateInstallmentPlan", () => {
  it("changes future installments only", async () => {
    const id = await create("p1");
    await ensure("2026-11-15");
    expect((await updateInstallmentPlan(prisma, "u1", id, { description: "Geladeira nova", amountCents: 31_000 })).ok).toBe(true);
    await ensure("2026-12-15");

    const rows = await prisma.expense.findMany({ where: { installmentPlanId: id }, orderBy: { installmentNumber: "asc" } });
    expect(rows.map((e) => [e.name, e.amountCents])).toEqual([
      ["Geladeira (1/3)", 30_000],
      ["Geladeira nova (2/3)", 31_000],
    ]);
  });

  it("never shrinks the total below an installment already created", async () => {
    const id = await create("p1", { ...fridge, firstDueDate: "2026-10-20" });
    await ensure("2026-11-15");
    expect(await updateInstallmentPlan(prisma, "u1", id, { totalInstallments: 1 })).toMatchObject({ ok: false, error: { code: "installments_below_created" } });
    expect((await updateInstallmentPlan(prisma, "u2", id, { totalInstallments: 2 })).ok).toBe(true);
  });
});

describe("deleteInstallmentPlan", () => {
  it("stops future installments and keeps the ones already created", async () => {
    const id = await create("p1");
    await ensure("2026-11-15");
    expect((await deleteInstallmentPlan(prisma, "d1", id)).ok).toBe(true);
    expect(await deleteInstallmentPlan(prisma, "d2", id)).toMatchObject({ ok: false, error: { code: "plan_not_found" } });

    await ensure("2026-12-15");
    expect(await prisma.expense.count({ where: { installmentPlanId: id } })).toBe(1);
  });
});

describe("listInstallmentPlans", () => {
  it("lists active plans with how many installments were launched", async () => {
    const fridgeId = await create("p1");
    const gone = await create("p2", { ...fridge, description: "Cancelado" });
    await deleteInstallmentPlan(prisma, "d1", gone);
    await ensure("2026-11-15");

    expect(await listInstallmentPlans(prisma)).toEqual([expect.objectContaining({ id: fridgeId, description: "Geladeira", createdInstallments: 1 })]);
  });
});
