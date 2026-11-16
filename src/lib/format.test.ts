import { describe, expect, it } from "vitest";
import { parseBRL } from "@/domain/money";
import { centsToInput, daysLabel, formatDate, formatMoney, formatPeriod, invoiceName } from "./format";

describe("format", () => {
  it("formats calendar days and periods in pt-BR", () => {
    expect(formatDate("2026-11-05")).toBe("05/11/2026");
    expect(formatPeriod("2026-11-01", "2026-11-30")).toBe("01/11/2026 a 30/11/2026");
  });

  it("names an invoice after the month it starts", () => {
    expect(invoiceName("2026-11-10")).toBe("novembro/2026");
    expect(invoiceName("2027-01-01")).toBe("janeiro/2027");
  });

  it("formats money", () => {
    expect(formatMoney(123_456)).toBe("R$ 1.234,56");
    expect(formatMoney(-500)).toBe("-R$ 5,00");
  });

  it("writes cents back as an editable value that parses to the same amount", () => {
    for (const cents of [0, 5, 1_000, 123_456, -250]) {
      expect(parseBRL(centsToInput(cents))).toEqual({ ok: true, value: cents });
    }
  });

  it("describes relative days", () => {
    expect([daysLabel(0), daysLabel(1), daysLabel(-1), daysLabel(5), daysLabel(-3)]).toEqual(["hoje", "amanhã", "ontem", "em 5 dias", "há 3 dias"]);
  });
});
