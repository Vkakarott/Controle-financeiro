import { describe, expect, it } from "vitest";
import { formatBRL, isCents, isStorableCents, MAX_AMOUNT_CENTS, parseBRL, sumCents } from "./money";

describe("parseBRL", () => {
  it.each([
    ["1.234,56", 123456],
    ["1234,56", 123456],
    ["R$ 1.234,56", 123456],
    ["R$1.000", 100000],
    ["0,05", 5],
    ["12,5", 1250],
    ["12.50", 1250],
    ["12.5", 1250],
    ["1.234", 123400],
    ["1.234.567", 123456700],
    ["363", 36300],
    ["0", 0],
    ["-R$ 3,00", -300],
    ["  1 000,00 ", 100000],
  ])("parses %s as %i cents", (text, expected) => {
    expect(parseBRL(text)).toEqual({ ok: true, value: expected });
  });

  it.each(["", "abc", "1,234", "1,2,3", "12.345,6.7", "1..000", "--5", "1,", ",5", "R$"])(
    "rejects %j",
    (text) => {
      const result = parseBRL(text);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe("invalid_amount");
    },
  );

  it("rejects values beyond the safe integer range", () => {
    expect(parseBRL("99999999999999999999").ok).toBe(false);
  });
});

describe("formatBRL", () => {
  it.each([
    [0, "R$ 0,00"],
    [5, "R$ 0,05"],
    [100, "R$ 1,00"],
    [123456, "R$ 1.234,56"],
    [100000000, "R$ 1.000.000,00"],
    [-36300, "-R$ 363,00"],
    [-5, "-R$ 0,05"],
  ])("formats %i as %s", (cents, expected) => {
    expect(formatBRL(cents)).toBe(expected);
  });

  it("round-trips with parseBRL", () => {
    for (const cents of [0, 1, 99, 100, 123456, -250075]) {
      expect(parseBRL(formatBRL(cents))).toEqual({ ok: true, value: cents });
    }
  });
});

describe("sumCents and isCents", () => {
  it("sums integers exactly", () => {
    expect(sumCents([10, 20, 30])).toBe(60);
    expect(sumCents([])).toBe(0);
  });

  it("throws when the sum is not a safe integer", () => {
    expect(() => sumCents([Number.MAX_SAFE_INTEGER, 1])).toThrow(RangeError);
  });

  it("recognizes integer cents only", () => {
    expect(isCents(100)).toBe(true);
    expect(isCents(10.5)).toBe(false);
    expect(isCents("100")).toBe(false);
    expect(isCents(Number.NaN)).toBe(false);
  });
});

describe("amount limits", () => {
  it("refuses amounts above what the database holds", () => {
    expect(parseBRL("21.474.836,47")).toEqual({ ok: true, value: MAX_AMOUNT_CENTS });
    expect(parseBRL("21.474.836,48")).toMatchObject({ ok: false, error: { code: "amount_too_large" } });
    expect(isStorableCents(-MAX_AMOUNT_CENTS)).toBe(true);
    expect(isStorableCents(MAX_AMOUNT_CENTS + 1)).toBe(false);
  });
});
