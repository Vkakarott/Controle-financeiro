import { describe, expect, it } from "vitest";
import { proposalLines } from "./proposal-view";

describe("proposalLines", () => {
  it("shows every argument with a label, in order", () => {
    expect(proposalLines({ name: "Mercado", amount: "50,00", dueDate: "2026-11-25", category: null })).toEqual([
      { label: "Nome", value: "Mercado" },
      { label: "Valor", value: "50,00" },
      { label: "Vencimento", value: "2026-11-25" },
      { label: "Categoria", value: "(nenhuma)" },
    ]);
  });

  it("shows a reference by its name and its id", () => {
    expect(proposalLines({ expense: { name: "Wi-Fi" } })).toEqual([{ label: "Despesa", value: '"Wi-Fi"' }]);
    expect(proposalLines({ expense: { id: "abc", name: "Wi-Fi" } })).toEqual([{ label: "Despesa", value: '"Wi-Fi", id abc' }]);
    expect(proposalLines({ income: { id: "abc" } })).toEqual([{ label: "Entrada", value: "id abc" }]);
  });

  it("hides nothing: unknown keys and nested values are shown as they are", () => {
    expect(proposalLines({ strange: { a: 1 }, flag: true, n: 3 })).toEqual([
      { label: "strange", value: '{"a":1}' },
      { label: "flag", value: "true" },
      { label: "n", value: "3" },
    ]);
  });
});
