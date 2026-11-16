import { describe, expect, it } from "vitest";
import {
  checkAmountCoversReservations,
  checkReservation,
  computeBalances,
  deltaForTargetBalance,
  realBalance,
  realBalanceOn,
  reservableCents,
  reservedBalance,
} from "./balance";
import { makeExpense, makeIncome, makePaidExpense, makeReceivedIncome, makeReservation } from "./testing/builders";

const base = { openingBalanceCents: 50000, openingDate: "2026-11-01" };

describe("realBalance", () => {
  it("starts from the opening balance", () => {
    expect(realBalance({ ...base, incomes: [], expenses: [] })).toBe(50000);
  });

  it("adds received incomes and subtracts paid expenses", () => {
    const result = realBalance({
      ...base,
      incomes: [makeReceivedIncome({ amountCents: 100000 })],
      expenses: [makePaidExpense({ amountCents: 30000 })],
    });
    expect(result).toBe(50000 + 100000 - 30000);
  });

  it("ignores receivable incomes and pending expenses", () => {
    const result = realBalance({
      ...base,
      incomes: [makeIncome({ amountCents: 999 })],
      expenses: [makeExpense({ amountCents: 999 })],
    });
    expect(result).toBe(50000);
  });

  it("uses the amount actually received or paid, not the planned one", () => {
    const result = realBalance({
      ...base,
      incomes: [makeReceivedIncome({ amountCents: 100000, receivedCents: 120000 })],
      expenses: [makePaidExpense({ amountCents: 30000, paidCents: 25000 })],
    });
    expect(result).toBe(50000 + 120000 - 25000);
  });

  it("ignores movements dated before the opening date", () => {
    const result = realBalance({
      ...base,
      incomes: [makeReceivedIncome({ receivedAt: "2026-10-31" })],
      expenses: [makePaidExpense({ paidAt: "2026-10-31" })],
    });
    expect(result).toBe(50000);
  });

  it("applies manual adjustments", () => {
    const adjustments = [{ date: "2026-11-03", deltaCents: -2500 }];
    expect(realBalance({ ...base, incomes: [], expenses: [], adjustments })).toBe(47500);
  });

  it("does not depend on which invoice an entry belongs to", () => {
    const incomes = [makeReceivedIncome({ invoiceId: "inv-out" }), makeReceivedIncome({ invoiceId: "inv-nov" })];
    expect(realBalance({ ...base, incomes, expenses: [] })).toBe(50000 + 200000);
  });
});

describe("reserved and free balance", () => {
  it("counts active reservations of pending expenses", () => {
    const a = makeExpense();
    const b = makeExpense();
    const reservations = [makeReservation(a.id, { amountCents: 4000 }), makeReservation(b.id, { amountCents: 6000 })];
    expect(reservedBalance([a, b], reservations)).toBe(10000);
  });

  it("ignores released reservations and reservations of paid expenses (paying consumes them)", () => {
    const pending = makeExpense();
    const paid = makePaidExpense();
    const reservations = [
      makeReservation(pending.id, { amountCents: 3000, status: "released" }),
      makeReservation(paid.id, { amountCents: 8000 }),
    ];
    expect(reservedBalance([pending, paid], reservations)).toBe(0);
  });

  it("free balance = real balance minus reservations, and can go negative", () => {
    const expense = makeExpense({ amountCents: 80000 });
    const balances = computeBalances({
      ...base,
      incomes: [],
      expenses: [expense],
      reservations: [makeReservation(expense.id, { amountCents: 80000 })],
    });
    expect(balances).toEqual({ realCents: 50000, reservedCents: 80000, freeCents: -30000 });
  });
});

describe("reservableCents and checkReservation", () => {
  const expense = makeExpense({ amountCents: 20000 });

  it("allows partial reservations and tracks what is left to reserve", () => {
    const reservations = [makeReservation(expense.id, { amountCents: 5000 })];
    expect(reservableCents(expense, reservations)).toBe(15000);
    expect(checkReservation(expense, reservations, 15000, 99999).ok).toBe(true);
  });

  it("rejects reserving more than the expense", () => {
    const result = checkReservation(expense, [], 20001, 99999);
    expect(result).toMatchObject({ ok: false, error: { code: "exceeds_expense" } });
  });

  it("rejects reserving above the free balance, telling how much is missing", () => {
    const result = checkReservation(expense, [], 20000, 15000);
    expect(result).toMatchObject({ ok: false, error: { code: "insufficient_free_balance" } });
    if (!result.ok) expect(result.error.message).toContain("faltam R$ 50,00");
  });

  it("rejects paid expenses and non-positive amounts", () => {
    expect(checkReservation(makePaidExpense(), [], 100, 99999)).toMatchObject({ ok: false, error: { code: "expense_paid" } });
    expect(checkReservation(expense, [], 0, 99999)).toMatchObject({ ok: false, error: { code: "invalid_amount" } });
  });
});

describe("checkAmountCoversReservations", () => {
  const expense = makeExpense({ amountCents: 20000 });
  const reservations = [
    makeReservation(expense.id, { amountCents: 8000 }),
    makeReservation(expense.id, { amountCents: 4000, status: "released" }),
    makeReservation("other", { amountCents: 50000 }),
  ];

  it("accepts an amount equal to or above the active reservations of the expense", () => {
    expect(checkAmountCoversReservations(expense.id, 8000, reservations).ok).toBe(true);
  });

  it("rejects an amount below them, telling how much is reserved", () => {
    const result = checkAmountCoversReservations(expense.id, 7999, reservations);
    expect(result).toMatchObject({ ok: false, error: { code: "amount_below_reserved" } });
    if (!result.ok) expect(result.error.message).toContain("R$ 80,00");
  });
});

describe("realBalanceOn", () => {
  it("counts only what moved up to the end of that day", () => {
    const input = {
      ...base,
      incomes: [makeReceivedIncome({ receivedAt: "2026-11-05", receivedCents: 10000 })],
      expenses: [makePaidExpense({ paidAt: "2026-11-10", paidCents: 3000 }), makeExpense({ amountCents: 999 })],
      adjustments: [{ date: "2026-11-12", deltaCents: -500 }],
    };
    expect(realBalanceOn(input, "2026-11-04")).toBe(50000);
    expect(realBalanceOn(input, "2026-11-05")).toBe(60000);
    expect(realBalanceOn(input, "2026-11-10")).toBe(57000);
    expect(realBalanceOn(input, "2026-11-30")).toBe(realBalance(input));
  });
});

describe("deltaForTargetBalance", () => {
  it("returns the adjustment that makes the real balance match the target", () => {
    expect(deltaForTargetBalance(50000, 36300)).toBe(-13700);
    expect(deltaForTargetBalance(0, 100)).toBe(100);
  });
});
