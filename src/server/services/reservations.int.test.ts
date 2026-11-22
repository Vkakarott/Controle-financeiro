import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestPrisma, resetWithUser, testUserDb } from "@/server/testing/db";
import { createExpense, payExpense } from "./expenses";
import { createIncome, receiveIncome } from "./incomes";
import { balancesOf, loadMoneyState } from "./ledger-state";
import { releaseReservation, reserveForExpense } from "./reservations";
import { adjustRealBalance, readSettings, setInvoiceStartDay, setOpeningBalance } from "./settings";

const root = createTestPrisma();
const prisma = testUserDb(root);

beforeEach(async () => {
  await resetWithUser(root);
});

afterAll(async () => {
  await root.$disconnect();
});

async function expense(key: string, amountCents: number): Promise<string> {
  const receipt = await createExpense(prisma, key, { name: "Conta", amountCents, dueDate: "2026-11-10" });
  if (!receipt.ok) throw new Error(receipt.error.message);
  return receipt.value.value.id;
}

async function balances() {
  const result = balancesOf(await prisma.$transaction((tx) => loadMoneyState(tx)));
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}

const open = (cents: number) => setOpeningBalance(prisma, `open-${cents}`, { balanceCents: cents, date: "2026-11-01" }, "2026-12-31");

describe("opening balance and adjustments", () => {
  it("is required before any balance is computed", async () => {
    const id = await expense("e1", 10_000);
    expect(await reserveForExpense(prisma, "r1", { expenseId: id, amountCents: 5_000 })).toMatchObject({
      ok: false,
      error: { code: "opening_balance_required" },
    });
  });

  it("can only be set once", async () => {
    expect((await open(100_000)).ok).toBe(true);
    expect(await open(200_000)).toMatchObject({ ok: false, error: { code: "opening_balance_already_set" } });
  });

  it("measures a past-dated adjustment against the balance on that day, not today's", async () => {
    await open(100_000);
    const id = await expense("e1", 20_000);
    await payExpense(prisma, "p1", { expenseId: id, paidAt: "2026-11-10" }, "2026-12-31");

    const result = await adjustRealBalance(prisma, "a1", { targetCents: 95_000, date: "2026-11-05" }, "2026-12-31");
    expect(result.ok && result.value.value).toEqual({ deltaCents: -5_000 });
    expect((await balances()).realCents).toBe(75_000);
  });

  it("refuses an adjustment dated after today", async () => {
    await open(100_000);
    const result = await adjustRealBalance(prisma, "a1", { targetCents: 90_000, date: "2026-11-16" }, "2026-11-15");
    expect(result).toMatchObject({ ok: false, error: { code: "future_adjustment_date" } });
    expect(await prisma.balanceAdjustment.count()).toBe(0);
  });

  it("refuses an adjustment dated before the opening balance", async () => {
    await open(100_000);
    expect(await adjustRealBalance(prisma, "a1", { targetCents: 90_000, date: "2026-10-31" }, "2026-12-31")).toMatchObject({
      ok: false,
      error: { code: "adjustment_before_opening" },
    });
    expect(await prisma.balanceAdjustment.count()).toBe(0);
    expect((await adjustRealBalance(prisma, "a2", { targetCents: 90_000, date: "2026-11-01" }, "2026-12-31")).ok).toBe(true);
  });

  it("refuses an opening balance dated after today", async () => {
    const result = await setOpeningBalance(prisma, "o1", { balanceCents: 1_000, date: "2026-11-16" }, "2026-11-15");
    expect(result).toMatchObject({ ok: false, error: { code: "future_opening_date" } });
    expect((await readSettings(prisma)).opening).toBeNull();
  });

  it("turns a stated real balance into a dated adjustment", async () => {
    await open(100_000);
    const result = await adjustRealBalance(prisma, "a1", { targetCents: 90_000, date: "2026-11-02" }, "2026-12-31");

    expect(result.ok && result.value.value).toEqual({ deltaCents: -10_000 });
    expect((await balances()).realCents).toBe(90_000);
    expect(await adjustRealBalance(prisma, "a2", { targetCents: 90_000, date: "2026-11-02" }, "2026-12-31")).toMatchObject({
      ok: false,
      error: { code: "no_adjustment_needed" },
    });
  });

  it("restricts the invoice start day", async () => {
    expect(await setInvoiceStartDay(prisma, "s1", 29)).toMatchObject({ ok: false, error: { code: "invalid_start_day" } });
    expect((await setInvoiceStartDay(prisma, "s2", 10)).ok).toBe(true);
  });
});

describe("reservations", () => {
  it("reduces the free balance but not the real one", async () => {
    await open(100_000);
    const id = await expense("e1", 60_000);

    expect((await reserveForExpense(prisma, "r1", { expenseId: id, amountCents: 40_000 })).ok).toBe(true);

    expect(await balances()).toEqual({ realCents: 100_000, reservedCents: 40_000, freeCents: 60_000 });
  });

  it("rejects reserving above the free balance", async () => {
    await open(30_000);
    const id = await expense("e1", 60_000);

    expect(await reserveForExpense(prisma, "r1", { expenseId: id, amountCents: 40_000 })).toMatchObject({
      ok: false,
      error: { code: "insufficient_free_balance" },
    });
    expect(await prisma.reservation.count()).toBe(0);
  });

  it("rejects reserving above what the expense still needs", async () => {
    await open(500_000);
    const id = await expense("e1", 60_000);
    await reserveForExpense(prisma, "r1", { expenseId: id, amountCents: 50_000 });

    expect(await reserveForExpense(prisma, "r2", { expenseId: id, amountCents: 20_000 })).toMatchObject({
      ok: false,
      error: { code: "exceeds_expense" },
    });
  });

  it("is idempotent for the same key", async () => {
    await open(100_000);
    const id = await expense("e1", 60_000);
    await reserveForExpense(prisma, "r1", { expenseId: id, amountCents: 40_000 });
    await reserveForExpense(prisma, "r1", { expenseId: id, amountCents: 40_000 });

    expect(await prisma.reservation.count()).toBe(1);
  });

  it("gives the money back when released", async () => {
    await open(100_000);
    const id = await expense("e1", 60_000);
    const reserved = await reserveForExpense(prisma, "r1", { expenseId: id, amountCents: 40_000 });
    if (!reserved.ok) throw new Error("setup");

    expect((await releaseReservation(prisma, "x1", reserved.value.value.id)).ok).toBe(true);

    expect((await balances()).freeCents).toBe(100_000);
    expect(await releaseReservation(prisma, "x2", reserved.value.value.id)).toMatchObject({ ok: false, error: { code: "already_released" } });
  });

  it("is consumed when the expense is paid", async () => {
    await open(100_000);
    const id = await expense("e1", 60_000);
    await reserveForExpense(prisma, "r1", { expenseId: id, amountCents: 60_000 });

    await payExpense(prisma, "p1", { expenseId: id, paidAt: "2026-11-05" }, "2026-12-31");

    expect(await balances()).toEqual({ realCents: 40_000, reservedCents: 0, freeCents: 40_000 });
  });

  it("counts received incomes in the free balance", async () => {
    await open(0);
    const income = await createIncome(prisma, "i1", { name: "Salário", amountCents: 80_000, expectedDate: "2026-11-05" });
    if (!income.ok) throw new Error("setup");
    await receiveIncome(prisma, "rc1", { incomeId: income.value.value.id, receivedAt: "2026-11-05" }, "2026-12-31");
    const id = await expense("e1", 60_000);

    expect((await reserveForExpense(prisma, "r1", { expenseId: id, amountCents: 60_000 })).ok).toBe(true);
    expect((await balances()).freeCents).toBe(20_000);
  });
});

describe("readSettings", () => {
  it("returns the defaults, then what the owner set", async () => {
    expect(await readSettings(prisma)).toEqual({ invoiceStartDay: 1, opening: null });
    await open(100_000);
    await setInvoiceStartDay(prisma, "s1", 10);
    expect(await readSettings(prisma)).toEqual({ invoiceStartDay: 10, opening: { balanceCents: 100_000, date: "2026-11-01" } });
  });
});
