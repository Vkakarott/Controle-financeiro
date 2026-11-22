import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestPrisma, resetWithUser, testUserDb } from "@/server/testing/db";
import { createExpense, deleteExpense, payExpense, updateExpense } from "./expenses";

const root = createTestPrisma();
const prisma = testUserDb(root);

beforeEach(async () => {
  await resetWithUser(root);
});

afterAll(async () => {
  await root.$disconnect();
});

const base = { name: "Aluguel", amountCents: 150_000, dueDate: "2026-11-10" };

async function create(key: string, overrides: Record<string, unknown> = {}): Promise<string> {
  const receipt = await createExpense(prisma, key, { ...base, ...overrides });
  if (!receipt.ok) throw new Error(receipt.error.message);
  return receipt.value.value.id;
}

describe("createExpense", () => {
  it("creates the expense in the invoice that contains its due date and logs the event", async () => {
    const id = await create("c1");

    const row = await prisma.expense.findUniqueOrThrow({ where: { id }, include: { invoice: true } });
    expect(row.invoice.periodStart.toISOString().slice(0, 10)).toBe("2026-11-01");
    expect(row.invoice.periodEnd.toISOString().slice(0, 10)).toBe("2026-11-30");
    expect((await prisma.ledgerEvent.findMany()).map((e) => e.type)).toEqual(["expense.created"]);
  });

  it("is idempotent for the same key", async () => {
    const first = await create("c1");
    const second = await create("c1");

    expect(second).toBe(first);
    expect(await prisma.expense.count()).toBe(1);
  });

  it("creates the missing invoices up to a future due date", async () => {
    await create("c1");
    await create("c2", { dueDate: "2027-01-15" });

    expect(await prisma.invoice.count()).toBe(3);
  });

  it("rejects invalid input without writing anything", async () => {
    const result = await createExpense(prisma, "c1", { ...base, amountCents: 0 });

    expect(result).toMatchObject({ ok: false, error: { code: "invalid_amount" } });
    expect(await prisma.expense.count()).toBe(0);
    expect(await prisma.invoice.count()).toBe(0);
  });

  it("rejects an unknown category and an unknown explicit invoice", async () => {
    expect(await createExpense(prisma, "c1", { ...base, categoryId: "nope" })).toMatchObject({
      ok: false,
      error: { code: "category_not_found" },
    });
    expect(await createExpense(prisma, "c2", { ...base, invoiceId: "nope" })).toMatchObject({
      ok: false,
      error: { code: "invoice_not_found" },
    });
  });

  it("rejects a date before the first invoice", async () => {
    await create("c1");
    const result = await createExpense(prisma, "c2", { ...base, dueDate: "2026-01-10" });
    expect(result).toMatchObject({ ok: false, error: { code: "date_before_first_invoice" } });
  });
});

describe("updateExpense", () => {
  it("changes only the given fields", async () => {
    const id = await create("c1");
    const result = await updateExpense(prisma, "u1", id, { name: "Aluguel novo", priority: "high" });

    expect(result.ok).toBe(true);
    const row = await prisma.expense.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ name: "Aluguel novo", priority: "high", amountCents: 150_000 });
  });

  it("keeps the invoice when the due date changes, and moves it only when asked", async () => {
    const id = await create("c1", { dueDate: "2026-11-10" });
    await create("c2", { dueDate: "2026-12-10" });
    const december = await prisma.invoice.findFirstOrThrow({ where: { periodStart: new Date("2026-12-01T00:00:00Z") } });
    const november = await prisma.invoice.findFirstOrThrow({ where: { periodStart: new Date("2026-11-01T00:00:00Z") } });

    await updateExpense(prisma, "u1", id, { dueDate: "2026-12-02" });
    expect((await prisma.expense.findUniqueOrThrow({ where: { id } })).invoiceId).toBe(november.id);

    await updateExpense(prisma, "u2", id, { invoiceId: december.id });
    expect((await prisma.expense.findUniqueOrThrow({ where: { id } })).invoiceId).toBe(december.id);
  });

  it("revalidates the merged result", async () => {
    const id = await create("c1", { dueDate: "2026-11-10" });
    const result = await updateExpense(prisma, "u1", id, { availableFrom: "2026-11-20" });
    expect(result).toMatchObject({ ok: false, error: { code: "available_after_due" } });
  });

  it("refuses an amount below the active reservations and accepts one that still covers them", async () => {
    const id = await create("c1");
    await prisma.reservation.create({ data: { expenseId: id, amountCents: 50_000 } });
    await prisma.reservation.create({ data: { expenseId: id, amountCents: 90_000, status: "released", releasedAt: new Date() } });

    expect(await updateExpense(prisma, "u1", id, { amountCents: 49_999 })).toMatchObject({ ok: false, error: { code: "amount_below_reserved" } });
    expect((await prisma.expense.findUniqueOrThrow({ where: { id } })).amountCents).toBe(150_000);
    expect((await updateExpense(prisma, "u2", id, { amountCents: 50_000 })).ok).toBe(true);
  });

  it("refuses to change a paid expense", async () => {
    const id = await create("c1");
    await payExpense(prisma, "p1", { expenseId: id, paidAt: "2026-11-10" }, "2026-12-31");
    expect(await updateExpense(prisma, "u1", id, { name: "x" })).toMatchObject({ ok: false, error: { code: "expense_paid" } });
  });
});

describe("deleteExpense", () => {
  it("soft deletes and releases the reservations", async () => {
    const id = await create("c1");
    await prisma.reservation.create({ data: { expenseId: id, amountCents: 50_000 } });

    expect((await deleteExpense(prisma, "d1", id)).ok).toBe(true);

    expect((await prisma.expense.findUniqueOrThrow({ where: { id } })).deletedAt).not.toBeNull();
    expect((await prisma.reservation.findFirstOrThrow()).status).toBe("released");
    expect(await deleteExpense(prisma, "d2", id)).toMatchObject({ ok: false, error: { code: "expense_not_found" } });
  });

  it("refuses to delete a paid expense", async () => {
    const id = await create("c1");
    await payExpense(prisma, "p1", { expenseId: id, paidAt: "2026-11-10" }, "2026-12-31");
    expect(await deleteExpense(prisma, "d1", id)).toMatchObject({ ok: false, error: { code: "expense_paid" } });
  });
});

describe("payExpense", () => {
  it("marks the expense as paid with the amount and date and consumes its reservations", async () => {
    const id = await create("c1");
    await prisma.reservation.create({ data: { expenseId: id, amountCents: 50_000 } });

    const result = await payExpense(prisma, "p1", { expenseId: id, paidAt: "2026-11-09", paidCents: 149_000 }, "2026-12-31");

    expect(result.ok && result.value.value).toEqual({ id, paidCents: 149_000 });
    const row = await prisma.expense.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ status: "paid", paidCents: 149_000 });
    expect(row.paidAt?.toISOString().slice(0, 10)).toBe("2026-11-09");
    expect((await prisma.reservation.findFirstOrThrow()).status).toBe("released");
  });

  it("answers the same way when the same key is retried", async () => {
    const id = await create("c1");
    await payExpense(prisma, "p1", { expenseId: id, paidAt: "2026-11-09" }, "2026-12-31");
    const retry = await payExpense(prisma, "p1", { expenseId: id, paidAt: "2026-11-09" }, "2026-12-31");

    expect(retry.ok && retry.value.replayed).toBe(true);
    expect(await prisma.ledgerEvent.count({ where: { type: "expense.paid" } })).toBe(1);
  });

  it("rejects a second payment with a new key", async () => {
    const id = await create("c1");
    await payExpense(prisma, "p1", { expenseId: id, paidAt: "2026-11-09" }, "2026-12-31");
    expect(await payExpense(prisma, "p2", { expenseId: id, paidAt: "2026-11-09" }, "2026-12-31")).toMatchObject({
      ok: false,
      error: { code: "already_paid" },
    });
  });

  it("refuses a payment dated after today and leaves the balance untouched", async () => {
    const id = await create("c1");
    const result = await payExpense(prisma, "p1", { expenseId: id, paidAt: "2026-11-16" }, "2026-11-15");

    expect(result).toMatchObject({ ok: false, error: { code: "future_paid_at" } });
    expect((await prisma.expense.findUniqueOrThrow({ where: { id } })).status).toBe("pending");
    expect((await payExpense(prisma, "p2", { expenseId: id, paidAt: "2026-11-15" }, "2026-11-15")).ok).toBe(true);
  });

  it("blocks payment before the release date unless forced", async () => {
    const id = await create("c1", { availableFrom: "2026-11-05" });
    expect(await payExpense(prisma, "p1", { expenseId: id, paidAt: "2026-11-01" }, "2026-12-31")).toMatchObject({
      ok: false,
      error: { code: "not_yet_available" },
    });
    expect((await payExpense(prisma, "p2", { expenseId: id, paidAt: "2026-11-01", force: true }, "2026-12-31")).ok).toBe(true);
  });
});
