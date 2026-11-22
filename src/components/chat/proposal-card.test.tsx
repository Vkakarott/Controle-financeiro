import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ProposalCard, type ProposalState } from "./proposal-card";

const proposal = { tool: "create_expense", title: "Criar despesa", args: { name: "<b>Mercado</b>", amount: "50,00", dueDate: "2026-11-25" }, token: "t", expiresAt: 0 };
const render = (state: Partial<ProposalState>): string =>
  renderToStaticMarkup(<ProposalCard state={{ proposal, status: "waiting", ...state }} onConfirm={() => undefined} onDiscard={() => undefined} />);

describe("ProposalCard", () => {
  it("shows what would be written, says nothing was written yet and offers to confirm or discard", () => {
    const html = render({});
    expect(html).toContain("Proposta do assistente: Criar despesa");
    expect(html).toContain("<dt");
    expect(html).toContain("&lt;b&gt;Mercado&lt;/b&gt;");
    expect(html).toContain("50,00");
    expect(html).toContain("2026-11-25");
    expect(html).toContain("Nada foi gravado ainda.");
    expect(html).toMatch(/<button type="button"[^>]*>Confirmar<\/button>/);
    expect(html).toMatch(/<button type="button"[^>]*>Descartar<\/button>/);
  });

  it("disables the buttons while confirming", () => {
    expect(render({ status: "confirming" }).match(/disabled=""/g)).toHaveLength(2);
  });

  it("replaces the buttons with the outcome", () => {
    for (const [status, text] of [["done", "Gravado."], ["failed", "Não foi gravado."], ["discarded", "Descartada: nada foi gravado."]] as const) {
      const html = render({ status, message: "Detalhe." });
      expect(html).toContain(text);
      expect(html).not.toContain("Confirmar");
      expect(html).not.toContain("Nada foi gravado ainda.");
    }
    expect(render({ status: "failed", message: "Despesa não encontrada." })).toContain("Despesa não encontrada.");
  });
});
