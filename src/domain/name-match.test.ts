import { describe, expect, it } from "vitest";
import { matchByName, sameName, normalizeName } from "./name-match";

const items = [{ name: "Wi-Fi" }, { name: "Aluguel" }, { name: "Conta de Luz" }, { name: "Luz do escritório" }, { name: "Água" }];
const byName = (query: string) => matchByName(items, query, (i) => i.name);

describe("normalizeName", () => {
  it("drops accents, case and punctuation", () => {
    expect(normalizeName("  Água-Quente! ")).toBe("agua quente");
  });
});

describe("matchByName", () => {
  it("finds an exact name regardless of accents, case, spaces and hyphens", () => {
    expect(byName("wifi")).toEqual({ kind: "one", item: { name: "Wi-Fi" } });
    expect(byName("WI FI")).toEqual({ kind: "one", item: { name: "Wi-Fi" } });
    expect(byName("agua")).toEqual({ kind: "one", item: { name: "Água" } });
  });

  it("falls back to names containing every word of the query", () => {
    expect(byName("escritorio")).toEqual({ kind: "one", item: { name: "Luz do escritório" } });
    expect(byName("conta luz")).toEqual({ kind: "one", item: { name: "Conta de Luz" } });
  });

  it("returns every candidate when the name is ambiguous, and none when nothing matches", () => {
    expect(byName("luz")).toEqual({ kind: "many", items: [{ name: "Conta de Luz" }, { name: "Luz do escritório" }] });
    expect(byName("internet")).toEqual({ kind: "none" });
    expect(byName("  ")).toEqual({ kind: "none" });
  });

  it("prefers the exact match over partial ones", () => {
    const list = [{ name: "Luz" }, { name: "Conta de Luz" }];
    expect(matchByName(list, "luz", (i) => i.name)).toEqual({ kind: "one", item: { name: "Luz" } });
  });
});

describe("sameName", () => {
  it("ignores case, accents, spaces and punctuation", () => {
    expect(sameName("Wi-Fi", "wifi")).toBe(true);
    expect(sameName("Água", "agua")).toBe(true);
  });

  it("does not accept a part of the name", () => {
    expect(sameName("Internet Casa", "Internet")).toBe(false);
  });

  it("never matches an empty name", () => {
    expect(sameName("", " - ")).toBe(false);
  });
});
