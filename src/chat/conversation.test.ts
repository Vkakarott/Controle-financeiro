import { describe, expect, it } from "vitest";
import { MAX_MODEL_CALLS, MAX_TOOL_CALLS, MAX_WRITES_PER_MESSAGE, TOOL_LIMIT_MESSAGE, WRITE_LIMIT_MESSAGE, runChatTurn } from "./conversation";
import type { ChatTurn } from "./history";
import { reply, scriptedModel, text, toolUse } from "./testing";
import type { ChatToolbox, ToolOutcome } from "./toolbox";

const HISTORY: ChatTurn[] = [{ role: "user", text: "quanto tenho?" }];

function fakeToolbox(outcomes: Record<string, ToolOutcome> = {}): ChatToolbox & { calls: { name: string; input: unknown }[] } {
  const calls: { name: string; input: unknown }[] = [];
  return {
    calls,
    definitions: [{ name: "get_summary", description: "Resumo", input_schema: { type: "object" } }],
    isWrite: (name) => name.startsWith("create_"),
    async call(name, input) {
      calls.push({ name, input });
      const proposal = name.startsWith("create_") ? { tool: name, title: name, args: input as Record<string, unknown> } : undefined;
      return outcomes[name] ?? { text: `resultado de ${name}`, isError: false, proposal };
    },
    async execute() {
      throw new Error("the conversation must never execute a write");
    },
    async close() {},
  };
}

describe("runChatTurn", () => {
  it("returns the model's text and sends it the system prompt, the tools and the history", async () => {
    const model = scriptedModel(reply("end_turn", text("Você tem "), text("R$ 10,00.")));
    const toolbox = fakeToolbox();

    const result = await runChatTurn(model, toolbox, "sistema", [...HISTORY, { role: "assistant", text: "R$ 5" }, { role: "user", text: "certeza?" }]);

    expect(result).toEqual({ status: "answered", reply: "Você tem \nR$ 10,00.", toolsUsed: [], proposals: [] });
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

    expect(result).toEqual({ status: "answered", reply: "Pronto.", toolsUsed: ["get_summary", "get_invoice"], proposals: [] });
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

  it("runs at most the allowed number of tools for one message and refuses the rest without running them", async () => {
    const many = Array.from({ length: MAX_TOOL_CALLS + 3 }, (_, i) => toolUse(`t${i}`, "get_summary"));
    const model = scriptedModel(reply("tool_use", ...many), reply("end_turn", text("Pronto.")));
    const toolbox = fakeToolbox();

    const result = await runChatTurn(model, toolbox, "sistema", HISTORY);

    expect(toolbox.calls).toHaveLength(MAX_TOOL_CALLS);
    expect(result).toMatchObject({ status: "answered", toolsUsed: Array(MAX_TOOL_CALLS).fill("get_summary") });
    const answers = model.requests[1].messages[2].content as { content: string; is_error: boolean }[];
    expect(answers).toHaveLength(MAX_TOOL_CALLS + 3);
    expect(answers.slice(MAX_TOOL_CALLS)).toEqual(many.slice(MAX_TOOL_CALLS).map((block) => ({ type: "tool_result", tool_use_id: (block as { id: string }).id, content: TOOL_LIMIT_MESSAGE, is_error: true })));
  });

  it("keeps the tool limit across model calls of the same message", async () => {
    const batch = (n: number) => reply("tool_use", ...Array.from({ length: 5 }, (_, i) => toolUse(`b${n}-${i}`, "get_summary")));
    const model = scriptedModel(batch(1), batch(2), batch(3), reply("end_turn", text("Pronto.")));
    const toolbox = fakeToolbox();

    await runChatTurn(model, toolbox, "sistema", HISTORY);

    expect(toolbox.calls).toHaveLength(MAX_TOOL_CALLS);
  });

  it("returns only a couple of proposed changes per message, wherever they come in the batch", async () => {
    const asked = reply("tool_use", toolUse("w1", "create_expense"), toolUse("r1", "get_summary"), toolUse("w2", "create_income"), toolUse("w3", "create_category"), toolUse("r2", "get_summary"));
    const model = scriptedModel(asked, reply("tool_use", toolUse("w4", "create_expense")), reply("end_turn", text("Pronto.")));
    const toolbox = fakeToolbox();

    await runChatTurn(model, toolbox, "sistema", HISTORY);

    const result = await runChatTurn(scriptedModel(asked, reply("end_turn", text("Pronto."))), fakeToolbox(), "sistema", HISTORY);

    expect(MAX_WRITES_PER_MESSAGE).toBe(2);
    expect(result).toMatchObject({ status: "answered", proposals: [{ tool: "create_expense" }, { tool: "create_income" }] });
    expect(toolbox.calls.map((call) => call.name)).toEqual(["create_expense", "get_summary", "create_income", "get_summary"]);
    const first = model.requests[1].messages[2].content as { tool_use_id: string; content: string; is_error: boolean }[];
    expect(first.find((answer) => answer.tool_use_id === "w3")).toMatchObject({ content: WRITE_LIMIT_MESSAGE, is_error: true });
    const second = model.requests[2].messages[4].content as { content: string; is_error: boolean }[];
    expect(second).toEqual([{ type: "tool_result", tool_use_id: "w4", content: WRITE_LIMIT_MESSAGE, is_error: true }]);
  });

  it("drops the proposals when the model does not finish its answer", async () => {
    const model = scriptedModel(reply("tool_use", toolUse("w1", "create_expense")), reply("max_tokens", text("Vou")));
    expect(await runChatTurn(model, fakeToolbox(), "sistema", HISTORY)).toEqual({ status: "stopped", reason: "cut_off", toolsUsed: ["create_expense"] });
  });
});
