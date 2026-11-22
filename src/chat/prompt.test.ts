import { describe, expect, it } from "vitest";
import { chatSystemPrompt } from "./prompt";

describe("chatSystemPrompt", () => {
  it("tells the model the day and, by default, that it only reads", () => {
    const prompt = chatSystemPrompt("2026-11-22", false);
    expect(prompt).toContain("Hoje é 2026-11-22");
    expect(prompt).toContain("só consulta");
    expect(prompt).not.toContain("Você pode criar");
  });

  it("describes what may and may not be written when writes are allowed", () => {
    const prompt = chatSystemPrompt("2026-11-22", true);
    expect(prompt).toContain("Você pode criar e editar despesas e entradas");
    expect(prompt).toContain("não paga, não recebe, não exclui");
    expect(prompt).not.toContain("só consulta");
  });
});
