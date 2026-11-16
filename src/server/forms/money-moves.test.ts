import { describe, expect, it } from "vitest";
import { parseAdjustment, parseReservation } from "./money-moves";
import { formOf } from "./test-form";

describe("reservation and adjustment forms", () => {
  it("parses a reservation", () => {
    expect(parseReservation(formOf({ id: "e1", amount: "50" }))).toEqual({ ok: true, value: { expenseId: "e1", amountCents: 5_000 } });
    expect(parseReservation(formOf({ id: "e1", amount: "" }))).toMatchObject({ ok: false, error: { message: "Informe o valor a reservar." } });
  });

  it("parses an adjustment with an optional reason", () => {
    expect(parseAdjustment(formOf({ target: "1.000,00", date: "2026-11-15", reason: "" }))).toEqual({ ok: true, value: { targetCents: 100_000, date: "2026-11-15" } });
    expect(parseAdjustment(formOf({ target: "10", date: "2026-11-15", reason: " tarifa " }))).toMatchObject({ value: { reason: "tarifa" } });
  });
});
