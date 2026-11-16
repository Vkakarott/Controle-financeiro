import { describe, expect, it } from "vitest";
import { parseOpeningBalance, parseStartDay } from "./settings";

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

describe("parseOpeningBalance", () => {
  it("reads the balance (zero and negative allowed) and its date", () => {
    expect(parseOpeningBalance(form({ balance: "1.500,00", date: "2026-11-15" }))).toEqual({ ok: true, value: { balanceCents: 150_000, date: "2026-11-15" } });
    expect(parseOpeningBalance(form({ balance: "-20", date: "2026-11-15" }))).toMatchObject({ ok: true, value: { balanceCents: -2_000 } });
    expect(parseOpeningBalance(form({ balance: "", date: "2026-11-15" }))).toMatchObject({ ok: false, error: { message: "Informe o saldo atual." } });
  });
});

describe("parseStartDay", () => {
  it("reads the day as an integer; the range is checked by the service", () => {
    expect(parseStartDay(form({ day: "10" }))).toEqual({ ok: true, value: 10 });
    expect(parseStartDay(form({ day: "" }))).toMatchObject({ ok: false });
  });
});
