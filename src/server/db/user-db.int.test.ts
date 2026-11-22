import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestPrisma, createTestUser, resetWithUser, testUserDb, TEST_USER_ID } from "@/server/testing/db";
import { USER_MODELS } from "./user-db";

const root = createTestPrisma();
const OTHER = "other-user";
const mine = testUserDb(root);
const theirs = testUserDb(root, OTHER);
const day = (iso: string): Date => new Date(`${iso}T00:00:00Z`);
const NOVEMBER = { periodStart: day("2026-11-01"), periodEnd: day("2026-11-30") };

beforeEach(async () => {
  await resetWithUser(root);
  await createTestUser(root, OTHER);
});

afterAll(async () => {
  await root.$disconnect();
});

describe("the list of user models", () => {
  it("is exactly the set of tables that have a userId column", async () => {
    const rows = await root.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'userId'`;
    expect(rows.map((row) => row.table_name).sort()).toEqual([...USER_MODELS].sort());
  });

  it("has a foreign key to User on every one of them", async () => {
    const rows = await root.$queryRaw<{ table_name: string }[]>`
      SELECT c.conrelid::regclass::text AS table_name FROM pg_constraint c
      WHERE c.contype = 'f' AND c.confrelid = '"User"'::regclass`;
    expect(rows.map((row) => row.table_name.replaceAll('"', "")).sort()).toEqual([...USER_MODELS].sort());
  });
});

describe("a user's database client", () => {
  it("creates rows for its user and reads only that user's rows", async () => {
    await mine.category.create({ data: { name: "Minha" } });
    await theirs.category.create({ data: { name: "Dela" } });

    expect((await mine.category.findMany()).map((c) => c.name)).toEqual(["Minha"]);
    expect((await theirs.category.findMany()).map((c) => c.name)).toEqual(["Dela"]);
    expect(await mine.category.count()).toBe(1);
    expect(await mine.category.findFirst({ where: { name: "Dela" } })).toBeNull();
    expect((await root.category.findMany({ orderBy: { name: "asc" } })).map((c) => c.userId)).toEqual([OTHER, TEST_USER_ID]);
  });

  it("cannot read, change or delete another user's row even with its id", async () => {
    const hers = await theirs.category.create({ data: { name: "Dela" } });

    expect(await mine.category.findUnique({ where: { id: hers.id } })).toBeNull();
    await expect(mine.category.findUniqueOrThrow({ where: { id: hers.id } })).rejects.toThrow();
    await expect(mine.category.update({ where: { id: hers.id }, data: { name: "Invadida" } })).rejects.toThrow();
    await expect(mine.category.delete({ where: { id: hers.id } })).rejects.toThrow();
    expect((await mine.category.updateMany({ data: { name: "Invadida" } })).count).toBe(0);
    expect((await mine.category.deleteMany()).count).toBe(0);
    expect(await root.category.findUniqueOrThrow({ where: { id: hers.id } })).toMatchObject({ name: "Dela", userId: OTHER });
  });

  it("ignores a userId the caller tries to set or filter by", async () => {
    const created = await mine.category.create({ data: { name: "Minha", userId: OTHER } });
    expect(created.userId).toBe(TEST_USER_ID);

    await mine.category.update({ where: { id: created.id }, data: { userId: OTHER } });
    expect((await root.category.findUniqueOrThrow({ where: { id: created.id } })).userId).toBe(TEST_USER_ID);

    await theirs.category.create({ data: { name: "Dela" } });
    expect(await mine.category.findMany({ where: { userId: OTHER } })).toHaveLength(1);
    expect((await mine.category.findMany({ where: { userId: OTHER } }))[0].name).toBe("Minha");
  });

  it("stamps the user on createMany and on the create half of an upsert", async () => {
    await mine.category.createMany({ data: [{ name: "A" }, { name: "B", userId: OTHER }] });
    await mine.settings.upsert({ where: { userId: OTHER }, update: { invoiceStartDay: 9 }, create: { invoiceStartDay: 5 } });

    expect(await root.category.count({ where: { userId: TEST_USER_ID } })).toBe(2);
    expect(await root.settings.findMany()).toMatchObject([{ userId: TEST_USER_ID, invoiceStartDay: 5 }]);
  });

  it("keeps the confinement inside a transaction", async () => {
    await theirs.category.create({ data: { name: "Dela" } });
    await mine.$transaction(async (tx) => {
      await tx.category.create({ data: { name: "Minha" } });
      expect((await tx.category.findMany()).map((c) => c.name)).toEqual(["Minha"]);
      expect(tx.$userId).toBe(TEST_USER_ID);
    });
    expect(await root.category.count({ where: { userId: TEST_USER_ID } })).toBe(1);
  });

  it("leaves tables without a user alone", async () => {
    expect(await mine.user.count()).toBe(2);
  });
});

describe("the database itself", () => {
  it("refuses a row created without a user", async () => {
    await expect(root.category.create({ data: { name: "Sem dono" } })).rejects.toThrow(/Category_userId_fkey/);
    await expect(root.invoice.create({ data: NOVEMBER })).rejects.toThrow(/Invoice_userId_fkey/);
    expect(await root.category.count()).toBe(0);
  });

  it("refuses an expense or income that points to another user's invoice, category, template or plan", async () => {
    const myInvoice = await mine.invoice.create({ data: NOVEMBER });
    const herInvoice = await theirs.invoice.create({ data: NOVEMBER });
    const herCategory = await theirs.category.create({ data: { name: "Dela" } });
    const herTemplate = await theirs.recurringTemplate.create({ data: { kind: "expense", name: "Dela", amountCents: 100, dayOfMonth: 5 } });
    const herPlan = await theirs.installmentPlan.create({
      data: { description: "Dela", amountCents: 100, totalInstallments: 2, firstInvoiceStart: day("2026-11-01"), dayOfMonth: 5 },
    });
    const expense = { name: "Minha", amountCents: 100, dueDate: day("2026-11-10"), invoiceId: myInvoice.id };

    await expect(mine.expense.create({ data: { ...expense, invoiceId: herInvoice.id } })).rejects.toThrow(/Expense_userId_invoiceId_fkey/);
    await expect(mine.expense.create({ data: { ...expense, categoryId: herCategory.id } })).rejects.toThrow(/Expense_userId_categoryId_fkey/);
    await expect(mine.expense.create({ data: { ...expense, templateId: herTemplate.id } })).rejects.toThrow(/Expense_userId_templateId_fkey/);
    await expect(mine.expense.create({ data: { ...expense, installmentPlanId: herPlan.id, installmentNumber: 1 } })).rejects.toThrow(/Expense_userId_installmentPlanId_fkey/);
    await expect(
      mine.income.create({ data: { name: "Minha", amountCents: 100, expectedDate: day("2026-11-10"), invoiceId: herInvoice.id } }),
    ).rejects.toThrow(/Income_userId_invoiceId_fkey/);
    await expect(mine.recurringTemplate.create({ data: { kind: "expense", name: "Minha", amountCents: 100, dayOfMonth: 5, categoryId: herCategory.id } })).rejects.toThrow(
      /RecurringTemplate_userId_categoryId_fkey/,
    );
    expect(await mine.expense.count()).toBe(0);
  });

  it("refuses a reservation that points to another user's expense", async () => {
    const herInvoice = await theirs.invoice.create({ data: NOVEMBER });
    const herExpense = await theirs.expense.create({ data: { name: "Dela", amountCents: 100, dueDate: day("2026-11-10"), invoiceId: herInvoice.id } });

    await expect(mine.reservation.create({ data: { expenseId: herExpense.id, amountCents: 50 } })).rejects.toThrow(/Reservation_userId_expenseId_fkey/);
    expect(await root.reservation.count()).toBe(0);
  });

  it("keeps uniqueness per user: two users may share a category name, an invoice period and an idempotency key", async () => {
    for (const db of [mine, theirs]) {
      await db.category.create({ data: { name: "Mercado" } });
      await db.invoice.create({ data: NOVEMBER });
      await db.ledgerEvent.create({ data: { idempotencyKey: "same-key", type: "t", payload: {} } });
      await db.settings.create({ data: {} });
    }
    await expect(mine.category.create({ data: { name: "MERCADO" } })).rejects.toThrow();
    await expect(mine.invoice.create({ data: { periodStart: day("2026-11-15"), periodEnd: day("2026-12-14") } })).rejects.toThrow();
    await expect(mine.ledgerEvent.create({ data: { idempotencyKey: "same-key", type: "t", payload: {} } })).rejects.toThrow();
    expect(await root.category.count()).toBe(2);
  });
});
