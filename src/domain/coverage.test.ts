import { describe, expect, it } from "vitest";
import { computeCoverage } from "./coverage";
import { makeExpense, makePaidExpense, makeReservation } from "./testing/builders";

describe("computeCoverage", () => {
  it('answers "tenho R$ 363, quanto falta para o financiamento?"', () => {
    const financing = makeExpense({ name: "Financiamento", amountCents: 85000 });
    const coverage = computeCoverage([financing], [], 36300);
    expect(coverage).toMatchObject({ requiredCents: 85000, shortfallCents: 48700, surplusCents: 0 });
  });

  it("reports a surplus instead of a shortfall when the money is enough", () => {
    const coverage = computeCoverage([makeExpense({ amountCents: 10000 })], [], 25000);
    expect(coverage).toMatchObject({ shortfallCents: 0, surplusCents: 15000 });
  });

  it("is exactly covered when available equals required", () => {
    const coverage = computeCoverage([makeExpense({ amountCents: 10000 })], [], 10000);
    expect(coverage).toMatchObject({ shortfallCents: 0, surplusCents: 0 });
  });

  it("counts money already reserved for the selected expenses", () => {
    const rent = makeExpense({ amountCents: 100000 });
    const coverage = computeCoverage([rent], [makeReservation(rent.id, { amountCents: 60000 })], 10000);
    expect(coverage).toMatchObject({ reservedForSelectionCents: 60000, shortfallCents: 30000 });
  });

  it("ignores reservations of expenses outside the selection and released ones", () => {
    const rent = makeExpense({ amountCents: 100000 });
    const other = makeExpense();
    const reservations = [
      makeReservation(other.id, { amountCents: 50000 }),
      makeReservation(rent.id, { amountCents: 40000, status: "released" }),
    ];
    expect(computeCoverage([rent], reservations, 0).shortfallCents).toBe(100000);
  });

  it("adds up several expenses and skips paid ones, listing them", () => {
    const paid = makePaidExpense({ amountCents: 99999 });
    const coverage = computeCoverage([makeExpense({ amountCents: 30000 }), makeExpense({ amountCents: 20000 }), paid], [], 10000);
    expect(coverage).toMatchObject({ requiredCents: 50000, shortfallCents: 40000, ignoredPaidIds: [paid.id] });
  });

  it("makes the shortfall bigger when the free balance is negative", () => {
    expect(computeCoverage([makeExpense({ amountCents: 10000 })], [], -5000).shortfallCents).toBe(15000);
  });

  it("needs nothing for an empty selection", () => {
    expect(computeCoverage([], [], 0)).toMatchObject({ requiredCents: 0, shortfallCents: 0 });
  });
});
