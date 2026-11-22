import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestPrisma, resetWithUser, testUserDb } from "@/server/testing/db";
import { createCategory, deleteCategory, listCategories, renameCategory } from "./categories";
import { createExpense, updateExpense } from "./expenses";
import { createIncome, updateIncome } from "./incomes";

const root = createTestPrisma();
const prisma = testUserDb(root);

beforeEach(async () => {
  await resetWithUser(root);
});

afterAll(async () => {
  await root.$disconnect();
});

async function category(key: string, name: string): Promise<string> {
  const receipt = await createCategory(prisma, key, { name });
  if (!receipt.ok) throw new Error(receipt.error.message);
  return receipt.value.value.id;
}

describe("createCategory", () => {
  it("creates a trimmed category, logs the event and is idempotent", async () => {
    const id = await category("c1", "  Casa ");
    expect(await category("c1", "  Casa ")).toBe(id);
    expect(await prisma.category.findUniqueOrThrow({ where: { id } })).toMatchObject({ name: "Casa", deletedAt: null });
    expect((await prisma.ledgerEvent.findMany()).map((e) => e.type)).toEqual(["category.created"]);
  });

  it("rejects a blank name and a name already in use, ignoring case", async () => {
    await category("c1", "Casa");
    expect(await createCategory(prisma, "c2", { name: " " })).toMatchObject({ ok: false, error: { code: "name_required" } });
    expect(await createCategory(prisma, "c3", { name: "casa" })).toMatchObject({ ok: false, error: { code: "category_exists" } });
    expect(await prisma.category.count()).toBe(1);
  });

  it("restores a deleted category with the same name", async () => {
    const id = await category("c1", "Casa");
    await deleteCategory(prisma, "d1", id);
    const receipt = await createCategory(prisma, "c2", { name: "CASA" });

    expect(receipt.ok && receipt.value.value).toEqual({ id, restored: true });
    expect(await prisma.category.findUniqueOrThrow({ where: { id } })).toMatchObject({ name: "CASA", deletedAt: null });
  });
});

describe("renameCategory", () => {
  it("renames, allows changing only the case and refuses a name taken by another category", async () => {
    const casa = await category("c1", "Casa");
    await category("c2", "Lazer");

    expect((await renameCategory(prisma, "r1", casa, { name: "Moradia" })).ok).toBe(true);
    expect((await renameCategory(prisma, "r2", casa, { name: "MORADIA" })).ok).toBe(true);
    expect(await renameCategory(prisma, "r3", casa, { name: "lazer" })).toMatchObject({ ok: false, error: { code: "category_exists" } });
    expect((await prisma.category.findUniqueOrThrow({ where: { id: casa } })).name).toBe("MORADIA");
  });

  it("refuses an unknown or deleted category", async () => {
    const id = await category("c1", "Casa");
    await deleteCategory(prisma, "d1", id);
    expect(await renameCategory(prisma, "r1", id, { name: "Outra" })).toMatchObject({ ok: false, error: { code: "category_not_found" } });
  });
});

describe("deleteCategory", () => {
  it("soft deletes: entries keep the link, but the category cannot be chosen again", async () => {
    const id = await category("c1", "Casa");
    const expense = await createExpense(prisma, "e1", { name: "Aluguel", amountCents: 100_000, dueDate: "2026-11-05", categoryId: id });
    if (!expense.ok) throw new Error(expense.error.message);

    expect((await deleteCategory(prisma, "d1", id)).ok).toBe(true);
    expect(await deleteCategory(prisma, "d2", id)).toMatchObject({ ok: false, error: { code: "category_not_found" } });
    expect((await prisma.expense.findUniqueOrThrow({ where: { id: expense.value.value.id } })).categoryId).toBe(id);
    expect(await createExpense(prisma, "e2", { name: "Luz", amountCents: 1_000, dueDate: "2026-11-05", categoryId: id })).toMatchObject({
      ok: false,
      error: { code: "category_not_found" },
    });
  });

  it("still lets entries that point to it be edited when the category is not touched", async () => {
    const id = await category("c1", "Casa");
    const expense = await createExpense(prisma, "e1", { name: "Aluguel", amountCents: 100_000, dueDate: "2026-11-05", categoryId: id });
    const income = await createIncome(prisma, "i1", { name: "Aluguel recebido", amountCents: 50_000, expectedDate: "2026-11-05", categoryId: id });
    if (!expense.ok || !income.ok) throw new Error("setup failed");
    await deleteCategory(prisma, "d1", id);

    expect((await updateExpense(prisma, "u1", expense.value.value.id, { amountCents: 110_000 })).ok).toBe(true);
    expect((await updateIncome(prisma, "u2", income.value.value.id, { amountCents: 55_000 })).ok).toBe(true);
    expect(await updateExpense(prisma, "u3", expense.value.value.id, { categoryId: id })).toMatchObject({
      ok: false,
      error: { code: "category_not_found" },
    });
  });
});

describe("listCategories", () => {
  it("lists every category by name, flagging the deleted ones", async () => {
    await category("c1", "Lazer");
    const casa = await category("c2", "Casa");
    await deleteCategory(prisma, "d1", casa);
    expect(await listCategories(prisma)).toEqual([
      { id: casa, name: "Casa", deleted: true },
      { id: expect.any(String), name: "Lazer", deleted: false },
    ]);
  });
});
