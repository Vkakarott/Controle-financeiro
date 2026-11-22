import { describe, expect, it } from "vitest";
import { MAX_MODEL_CALLS, runChatTurn } from "./conversation";
import type { ChatTurn } from "./history";
import { reply, scriptedModel, text, toolUse } from "./testing";
import type { ChatToolbox, ToolOutcome } from "./toolbox";

const HISTORY: ChatTurn[] = [{ role: "user", text: "quanto tenho?" }];

function fakeToolbox(outcomes: Record<string, ToolOutcome> = {}): ChatToolbox & { calls: { name: string; input: unknown }[] } {
  const calls: { name: string; input: unknown }[] = [];
  return {
    calls,
    definitions: [{ name: "get_summary", description: "Resumo", input_schema: { type: "object" } }],
    async call(name, input) {
      calls.push({ name, input });
      return outcomes[name] ?? { text: `resultado de ${name}`, isError: false };
    },
    async close() {},
  };
}

describe("runChatTurn", () => {
  it("returns the model's text and sends it the system prompt, the tools and the history", async () => {
    const model = scriptedModel(reply("end_turn", text("Você tem "), text("R$ 10,00.")));
    const toolbox = fakeToolbox();

    const result = await runChatTurn(model, toolbox, "sistema", [...HISTORY, { role: "assistant", text: "R$ 5" }, { role: "user", text: "certeza?" }]);

    expect(result).toEqual({ status: "answered", reply: "Você tem \nR$ 10,00.", toolsUsed: [] });
    expect(model.requests).toHaveLength(1);
    expect(model.requests[0]).toEqual({
      system: "sistema",
      tools: toolbox.definitions,
      messages: [
        { role: "user", content: "quanto tenho?" },
        { role: "assistant", content: "R$ 5" },
        { role: "user", content: "certeza?" },
      ],
    });
  });

  it("runs the requested tools and answers them all in a single message", async () => {
    const asked = reply("tool_use", text("Vou conferir."), toolUse("t1", "get_summary"), toolUse("t2", "get_invoice", { invoiceId: "x" }));
    const model = scriptedModel(asked, reply("end_turn", text("Pronto.")));
    const toolbox = fakeToolbox({ get_invoice: { text: "Fatura não encontrada.", isError: true } });

    const result = await runChatTurn(model, toolbox, "sistema", HISTORY);

    expect(result).toEqual({ status: "answered", reply: "Pronto.", toolsUsed: ["get_summary", "get_invoice"] });
    expect(toolbox.calls).toEqual([
      { name: "get_summary", input: {} },
      { name: "get_invoice", input: { invoiceId: "x" } },
    ]);
    expect(model.requests[1].messages.slice(1)).toEqual([
      { role: "assistant", content: asked.content },
      {
        role: "user",
        content: [
          { type: "tool_result", tool_use_id: "t1", content: "resultado de get_summary", is_error: false },
          { type: "tool_result", tool_use_id: "t2", content: "Fatura não encontrada.", is_error: true },
        ],
      },
    ]);
  });

  it("stops after the call limit when the model keeps asking for tools", async () => {
    const model = scriptedModel(reply("tool_use", toolUse("t", "get_summary")));
    const toolbox = fakeToolbox();

    const result = await runChatTurn(model, toolbox, "sistema", HISTORY);

    expect(result).toEqual({ status: "stopped", reason: "too_many_steps", toolsUsed: Array(MAX_MODEL_CALLS).fill("get_summary") });
    expect(model.requests).toHaveLength(MAX_MODEL_CALLS);
  });

  it("reports a refusal, a cut-off answer and an answer without text, without reading the content", async () => {
    const run = (stop: Parameters<typeof reply>[0], ...blocks: Parameters<typeof reply>[1][]) =>
      runChatTurn(scriptedModel(reply(stop, ...blocks)), fakeToolbox(), "sistema", HISTORY);

    expect(await run("refusal")).toEqual({ status: "stopped", reason: "refusal", toolsUsed: [] });
    expect(await run("max_tokens", text("Você tem R$"))).toEqual({ status: "stopped", reason: "cut_off", toolsUsed: [] });
    expect(await run("end_turn")).toEqual({ status: "stopped", reason: "no_answer", toolsUsed: [] });
    expect(await run("pause_turn", text("  "))).toEqual({ status: "stopped", reason: "no_answer", toolsUsed: [] });
  });
});
