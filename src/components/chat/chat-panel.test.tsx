import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// The server action pulls in the session and the database; the component only needs its shape here.
vi.mock("@/app/actions/chat", () => ({ sendChatMessage: vi.fn(), confirmChatProposal: vi.fn() }));

import { ChatPanel, Transcript, scopeNote } from "./chat-panel";

describe("ChatPanel", () => {
  it("starts empty, says it only reads and that data goes to the Claude API", () => {
    const html = renderToStaticMarkup(<ChatPanel allowWrites={false} />);
    expect(html).toContain("O chat só consulta seus dados.");
    expect(html).toContain("enviados à API do Claude (Anthropic)");
    expect(html).toContain('aria-label="Mensagem"');
    expect(html).toMatch(/<button type="submit" disabled=""/);
    expect(html).not.toContain("Nova conversa");
  });

  it("says what it may write when writes are allowed", () => {
    expect(scopeNote(true)).toContain("pode propor lançamentos");
    expect(scopeNote(true)).toContain("nada é gravado sem você confirmar no botão");
    expect(scopeNote(true)).toContain("Pagar, receber e excluir, só pelo painel");
  });
});

describe("Transcript", () => {
  it("shows each turn as text, labelled for screen readers, and escapes markup from the model", () => {
    const html = renderToStaticMarkup(
      <Transcript pending={false} turns={[{ role: "user", text: "quanto tenho?" }, { role: "assistant", text: "<b>R$ 10</b>", signature: "s" }]} />,
    );
    expect(html).toContain('<span class="sr-only">Você: </span>quanto tenho?');
    expect(html).toContain('<span class="sr-only">Assistente: </span>&lt;b&gt;R$ 10&lt;/b&gt;');
    expect(html).not.toContain("Consultando");
  });

  it("shows that an answer is on the way", () => {
    expect(renderToStaticMarkup(<Transcript pending turns={[]} />)).toContain("Consultando…");
  });
});
