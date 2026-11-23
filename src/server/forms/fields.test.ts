import { describe, expect, it } from "vitest";
import { ok } from "@/domain/result";
import { checkbox, collect, date, integer, money, optionalDate, optionalInteger, optionalMoney, optionalText, priority, text } from "./fields";

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

const codeOf = (result: { ok: boolean; error?: { code: string } }) => (result.ok ? null : result.error?.code);

describe("form fields", () => {
  it("reads trimmed text and rejects a blank required field", () => {
    expect(text(form({ name: "  Luz " }), "name", "o nome")).toEqual(ok("Luz"));
    expect(text(form({ name: "  " }), "name", "o nome")).toMatchObject({ ok: false, error: { message: "Informe o nome." } });
    expect(optionalText(form({}), "name")).toBeNull();
  });

  it("reads money in Brazilian format", () => {
    expect(money(form({ v: "1.234,56" }), "v", "o valor")).toEqual(ok(123_456));
    expect(money(form({ v: "-10" }), "v", "o valor")).toEqual(ok(-1_000));
    expect(codeOf(money(form({ v: "abc" }), "v", "o valor"))).toBe("invalid_amount");
    expect(optionalMoney(form({ v: "" }), "v", "o valor")).toEqual(ok(null));
    expect(codeOf(money(form({ v: "99.999.999,99" }), "v", "o valor"))).toBe("amount_too_large");
  });

  it("reads an optional money field exactly like a required one once it is filled", () => {
    expect(optionalMoney(form({}), "v", "o valor pago")).toEqual(ok(null));
    expect(optionalMoney(form({ v: "   " }), "v", "o valor pago")).toEqual(ok(null));
    expect(optionalMoney(form({ v: "1.234,56" }), "v", "o valor pago")).toEqual(ok(123_456));
    expect(codeOf(optionalMoney(form({ v: "abc" }), "v", "o valor pago"))).toBe("invalid_amount");
  });

  it("keeps amount_too_large for an optional money field, with the same message as a required one", () => {
    const required = money(form({ v: "99.999.999,99" }), "v", "o valor pago");
    const optional = optionalMoney(form({ v: "99.999.999,99" }), "v", "o valor pago");

    expect(codeOf(optional)).toBe("amount_too_large");
    expect(optional).toEqual(required);
    // Just above the largest amount the database stores.
    expect(codeOf(optionalMoney(form({ v: "21.474.836,48" }), "v", "o valor pago"))).toBe("amount_too_large");
    expect(optionalMoney(form({ v: "21.474.836,47" }), "v", "o valor pago")).toEqual(ok(2_147_483_647));
  });

  it("reads ISO dates from date inputs", () => {
    expect(date(form({ d: "2026-11-15" }), "d", "a data")).toEqual(ok("2026-11-15"));
    expect(codeOf(date(form({ d: "15/11/2026" }), "d", "a data"))).toBe("invalid_date");
    expect(optionalDate(form({ d: "" }), "d", "a data")).toEqual(ok(null));
  });

  it("reads integers, priorities and checkboxes", () => {
    expect(integer(form({ n: "12" }), "n", "o dia")).toEqual(ok(12));
    expect(codeOf(integer(form({ n: "1.5" }), "n", "o dia"))).toBe("invalid_number");
    expect(optionalInteger(form({}), "n", "o dia")).toEqual(ok(null));
    expect(priority(form({}), "p")).toEqual(ok("none"));
    expect(priority(form({ p: "high" }), "p")).toEqual(ok("high"));
    expect(codeOf(priority(form({ p: "urgent" }), "p"))).toBe("invalid_priority");
    expect(checkbox(form({ c: "on" }), "c")).toBe(true);
    expect(checkbox(form({}), "c")).toBe(false);
  });

  it("collects fields and stops at the first failure", () => {
    const data = form({ name: "Luz", v: "10" });
    expect(collect({ name: text(data, "name", "o nome"), amount: money(data, "v", "o valor") })).toEqual(ok({ name: "Luz", amount: 1_000 }));
    expect(codeOf(collect({ name: text(data, "x", "o nome"), amount: money(data, "y", "o valor") }))).toBe("required");
  });
});
