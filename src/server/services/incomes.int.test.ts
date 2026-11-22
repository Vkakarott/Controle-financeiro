import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestPrisma, resetWithUser, testUserDb } from "@/server/testing/db";
import { createIncome, deleteIncome, receiveIncome, updateIncome } from "./incomes";

const root = createTestPrisma();
const prisma = testUserDb(root);

beforeEach(async () => {
  await resetWithUser(root);
});

afterAll(async () => {
  await root.$disconnect();
});

const base = { name: "Salário", amountCents: 500_000, expectedDate: "2026-11-05" };

async function create(key: string, overrides: Record<string, unknown> = {}): Promise<string> {
  const receipt = await createIncome(prisma, key, { ...base, ...overrides });
  if (!receipt.ok) throw new Error(receipt.error.message);
  return receipt.value.value.id;
}

describe("createIncome", () => {
  it("creates the income in the invoice that contains its expected date and logs the event", async () => {
    const id = await create("c1");

    const row = await prisma.income.findUniqueOrThrow({ where: { id }, include: { invoice: true } });
    expect(row.status).toBe("receivable");
    expect(row.invoice.periodStart.toISOString().slice(0, 10)).toBe("2026-11-01");
    expect((await prisma.ledgerEvent.findMany()).map((e) => e.type)).toEqual(["income.created"]);
  });

  it("is idempotent for the same key", async () => {
    const first = await create("c1");
    expect(await create("c1")).toBe(first);
    expect(await prisma.income.count()).toBe(1);
  });

  it("rejects invalid input and unknown references without writing anything", async () => {
    expect(await createIncome(prisma, "c1", { ...base, amountCents: -5 })).toMatchObject({ ok: false, error: { code: "invalid_amount" } });
    expect(await createIncome(prisma, "c2", { ...base, categoryId: "nope" })).toMatchObject({ ok: false, error: { code: "category_not_found" } });
    expect(await prisma.income.count()).toBe(0);
    expect(await prisma.invoice.count()).toBe(0);
  });
});

describe("updateIncome", () => {
  it("changes only the given fields", async () => {
    const id = await create("c1");
    expect((await updateIncome(prisma, "u1", id, { name: "Salário líquido", amountCents: 450_000 })).ok).toBe(true);
    expect(await prisma.income.findUniqueOrThrow({ where: { id } })).toMatchObject({ name: "Salário líquido", amountCents: 450_000 });
  });

  it("refuses to change a received income", async () => {
    const id = await create("c1");
    await receiveIncome(prisma, "r1", { incomeId: id, receivedAt: "2026-11-05" }, "2026-12-31");
    expect(await updateIncome(prisma, "u1", id, { name: "x" })).toMatchObject({ ok: false, error: { code: "income_received" } });
  });
});

describe("deleteIncome", () => {
  it("soft deletes a receivable income and refuses a received one", async () => {
    const id = await create("c1");
    expect((await deleteIncome(prisma, "d1", id)).ok).toBe(true);
    expect((await prisma.income.findUniqueOrThrow({ where: { id } })).deletedAt).not.toBeNull();
    expect(await deleteIncome(prisma, "d2", id)).toMatchObject({ ok: false, error: { code: "income_not_found" } });

    const received = await create("c2");
    await receiveIncome(prisma, "r1", { incomeId: received, receivedAt: "2026-11-05" }, "2026-12-31");
    expect(await deleteIncome(prisma, "d3", received)).toMatchObject({ ok: false, error: { code: "income_received" } });
  });
});

describe("receiveIncome", () => {
  it("refuses a receipt dated after today", async () => {
    const id = await create("c1");
    expect(await receiveIncome(prisma, "r1", { incomeId: id, receivedAt: "2026-11-16" }, "2026-11-15")).toMatchObject({ ok: false, error: { code: "future_received_at" } });
    expect((await prisma.income.findUniqueOrThrow({ where: { id } })).status).toBe("receivable");
  });

  it("marks the income as received with the amount and date", async () => {
    const id = await create("c1");
    const result = await receiveIncome(prisma, "r1", { incomeId: id, receivedAt: "2026-11-06", receivedCents: 480_000 }, "2026-12-31");

    expect(result.ok && result.value.value).toEqual({ id, receivedCents: 480_000 });
    const row = await prisma.income.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ status: "received", receivedCents: 480_000 });
    expect(row.receivedAt?.toISOString().slice(0, 10)).toBe("2026-11-06");
  });

  it("answers the same way when the key repeats, and rejects a second receipt with a new key", async () => {
    const id = await create("c1");
    await receiveIncome(prisma, "r1", { incomeId: id, receivedAt: "2026-11-06" }, "2026-12-31");

    const retry = await receiveIncome(prisma, "r1", { incomeId: id, receivedAt: "2026-11-06" }, "2026-12-31");
    expect(retry.ok && retry.value.replayed).toBe(true);
    expect(await receiveIncome(prisma, "r2", { incomeId: id, receivedAt: "2026-11-06" }, "2026-12-31")).toMatchObject({
      ok: false,
      error: { code: "already_received" },
    });
  });
});
