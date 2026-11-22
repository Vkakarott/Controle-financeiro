import Anthropic from "@anthropic-ai/sdk";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { logger } from "@/server/logger";
import { createTestPrisma, createTestUser, resetWithUser, testUserDb } from "@/server/testing/db";
import { SIGNED_OUT_MESSAGE, answerChat, answerUser, type AnswerDeps } from "./answer";
import { CHAT_NOT_ALLOWED_MESSAGE, CHAT_UNAVAILABLE_MESSAGE, type ChatConfig, type EnabledChatConfig } from "./config";
import type { ChatModel } from "./conversation";
import { STOP_MESSAGES } from "./errors";
import { costing, reply, scriptedModel, text, toolUse } from "./testing";
import { USAGE_MESSAGES, tokensToday } from "./usage";

const root = createTestPrisma();
const prisma = testUserDb(root);
const ALLOWED = { email: "dono@example.com" };
const NOW = new Date("2026-11-20T15:00:00.000Z");
const ENABLED: EnabledChatConfig = {
  enabled: true,
  apiKey: "sk-ant-test-key",
  model: "claude-opus-5-5",
  allowWrites: false,
  allowedEmails: [ALLOWED.email],
  limits: { messagesPerHour: 3, tokensPerDay: 1000 },
  maxOutputTokens: 2000,
};
const ASK = [{ role: "user", text: "Mercado existe?" }];

const depsWith = (model: ChatModel, config: ChatConfig = ENABLED): AnswerDeps => ({ db: prisma, today: () => "2026-11-20", config, model: () => model, now: () => NOW });

beforeEach(async () => {
  await resetWithUser(root);
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await root.$disconnect();
});

describe("answerChat", () => {
  it("says the chat is off without an API key and does not call the model", async () => {
    const model = scriptedModel(reply("end_turn", text("oi")));
    expect(await answerChat(depsWith(model, { enabled: false }), ASK)).toEqual({ ok: false, message: CHAT_UNAVAILABLE_MESSAGE });
    expect(model.requests).toHaveLength(0);
  });

  it("rejects an invalid history without calling the model", async () => {
    const model = scriptedModel(reply("end_turn", text("oi")));
    expect(await answerChat(depsWith(model), [{ role: "assistant", text: "oi" }])).toMatchObject({ ok: false });
    expect(model.requests).toHaveLength(0);
  });

  it("lets the model read real data through a tool and returns its answer", async () => {
    await prisma.category.create({ data: { name: "Mercado" } });
    const model = scriptedModel(reply("tool_use", toolUse("t1", "list_registry")), reply("end_turn", text("Sim, existe.")));

    expect(await answerChat(depsWith(model), ASK)).toEqual({ ok: true, reply: "Sim, existe." });
    expect(model.requests[0].system).toContain("Hoje é 2026-11-20");
    expect(model.requests[0].tools.map((tool) => tool.name)).not.toContain("create_category");
    expect(JSON.stringify(model.requests[1].messages)).toContain("Mercado");
  });

  it("does not write in read-only mode even when the model asks for a writing tool", async () => {
    const model = scriptedModel(reply("tool_use", toolUse("t1", "create_category", { name: "Lazer" })), reply("end_turn", text("Não posso criar.")));

    expect(await answerChat(depsWith(model), ASK)).toEqual({ ok: true, reply: "Não posso criar." });
    expect(await prisma.category.count()).toBe(0);
    expect(JSON.stringify(model.requests[1].messages)).toContain('"is_error":true');
  });

  it("writes through the model when writes are allowed", async () => {
    const model = scriptedModel(reply("tool_use", toolUse("t1", "create_category", { name: "Lazer" })), reply("end_turn", text("Criada.")));

    expect(await answerChat(depsWith(model, { ...ENABLED, allowWrites: true }), ASK)).toEqual({ ok: true, reply: "Criada." });
    expect(await prisma.category.count()).toBe(1);
  });

  it("turns a model stop into a sentence for the owner", async () => {
    expect(await answerChat(depsWith(scriptedModel(reply("refusal"))), ASK)).toEqual({ ok: false, message: STOP_MESSAGES.refusal });
  });

  it("explains an API failure and logs neither the key, the error text nor the conversation", async () => {
    const error = vi.spyOn(logger, "error").mockImplementation(() => undefined);
    const info = vi.spyOn(logger, "info").mockImplementation(() => undefined);
    const failing: ChatModel = {
      respond: async () => {
        throw Anthropic.APIError.generate(401, { error: { message: "invalid x-api-key sk-ant-test-key" } }, "invalid x-api-key sk-ant-test-key", new Headers());
      },
    };

    const answer = await answerChat(depsWith(failing), ASK);

    expect(answer).toMatchObject({ ok: false });
    expect(JSON.stringify(answer)).toContain("ANTHROPIC_API_KEY foi recusada");
    expect(error.mock.calls).toEqual([[{ name: "AuthenticationError", status: 401 }, "chat turn failed"]]);
    expect(JSON.stringify([error.mock.calls, info.mock.calls, answer])).not.toMatch(/sk-ant-test-key|Mercado existe/);
  });

  it("logs the tools used on success, without the conversation", async () => {
    const info = vi.spyOn(logger, "info").mockImplementation(() => undefined);
    const model = scriptedModel(reply("tool_use", toolUse("t1", "list_registry")), reply("end_turn", text("Sim.")));

    await answerChat(depsWith(model), ASK);

    expect(info.mock.calls).toEqual([[{ status: "answered", toolsUsed: ["list_registry"] }, "chat turn finished"]]);
  });
});

describe("spending limits", () => {
  const answering = () => scriptedModel(costing(100, reply("end_turn", text("oi"))));

  it("refuses the message after the hourly limit without calling the model", async () => {
    const model = answering();
    for (let i = 0; i < ENABLED.limits.messagesPerHour; i++) expect(await answerChat(depsWith(model), ASK)).toEqual({ ok: true, reply: "oi" });

    expect(await answerChat(depsWith(model), ASK)).toEqual({ ok: false, message: USAGE_MESSAGES.too_many_messages });
    expect(model.requests).toHaveLength(ENABLED.limits.messagesPerHour);
  });

  it("adds up the tokens of every model call and refuses the next message once the day is spent", async () => {
    const model = scriptedModel(costing(600, reply("tool_use", toolUse("t1", "list_registry"))), costing(500, reply("end_turn", text("Pronto."))));

    expect(await answerChat(depsWith(model), ASK)).toEqual({ ok: true, reply: "Pronto." });
    expect(await tokensToday(prisma, NOW)).toBe(1100);
    expect(await answerChat(depsWith(model), ASK)).toEqual({ ok: false, message: USAGE_MESSAGES.out_of_tokens });
    expect(model.requests).toHaveLength(2);
  });

  it("stops asking the model in the middle of a message when the day runs out", async () => {
    const model = scriptedModel(costing(1000, reply("tool_use", toolUse("t1", "list_registry"))), costing(10, reply("end_turn", text("Pronto."))));

    expect(await answerChat(depsWith(model), ASK)).toEqual({ ok: false, message: STOP_MESSAGES.out_of_tokens });
    expect(model.requests).toHaveLength(1);
  });

  it("does not count a message refused for an invalid history", async () => {
    await answerChat(depsWith(answering()), [{ role: "assistant", text: "oi" }]);
    expect(await prisma.chatUsage.count()).toBe(0);
  });

  it("limits each user apart", async () => {
    await createTestUser(root, "other-user");
    const model = answering();
    for (let i = 0; i <= ENABLED.limits.messagesPerHour; i++) await answerChat(depsWith(model), ASK);

    const asOther: AnswerDeps = { ...depsWith(model), db: testUserDb(root, "other-user") };
    expect(await answerChat(asOther, ASK)).toEqual({ ok: true, reply: "oi" });
  });
});

describe("answerUser", () => {
  it("refuses a request without a signed-in user before anything else runs", async () => {
    const model = scriptedModel(reply("end_turn", text("oi")));
    expect(await answerUser(null, depsWith(model), ASK)).toEqual({ ok: false, message: SIGNED_OUT_MESSAGE });
    expect(model.requests).toHaveLength(0);
  });

  it("refuses an account that is not on the allowed list, without calling the model", async () => {
    const model = scriptedModel(reply("end_turn", text("oi")));
    expect(await answerUser({ email: "outra@example.com" }, depsWith(model), ASK)).toEqual({ ok: false, message: CHAT_NOT_ALLOWED_MESSAGE });
    expect(await answerUser(ALLOWED, depsWith(model, { ...ENABLED, allowedEmails: [] }), ASK)).toEqual({ ok: false, message: CHAT_NOT_ALLOWED_MESSAGE });
    expect(model.requests).toHaveLength(0);
  });

  it("answers an allowed account", async () => {
    expect(await answerUser(ALLOWED, depsWith(scriptedModel(reply("end_turn", text("oi")))), ASK)).toEqual({ ok: true, reply: "oi" });
  });
});

describe("the chat of two users", () => {
  it("lets the model reach only the data of the user who is asking", async () => {
    const OTHER = "other-user";
    await createTestUser(root, OTHER);
    await prisma.category.create({ data: { name: "Categoria-da-Ana" } });
    const asBia: AnswerDeps = { ...depsWith(scriptedModel(reply("tool_use", toolUse("t1", "list_registry")), reply("end_turn", text("Nada.")))), db: testUserDb(root, OTHER) };
    const model = asBia.model(ENABLED) as ReturnType<typeof scriptedModel>;

    expect(await answerUser(ALLOWED, asBia, ASK)).toEqual({ ok: true, reply: "Nada." });
    expect(JSON.stringify(model.requests)).not.toContain("Categoria-da-Ana");
  });

  it("writes for the user who is asking, never for another", async () => {
    const OTHER = "other-user";
    await createTestUser(root, OTHER);
    const model = scriptedModel(reply("tool_use", toolUse("t1", "create_category", { name: "Lazer" })), reply("end_turn", text("Criada.")));
    const asBia: AnswerDeps = { ...depsWith(model, { ...ENABLED, allowWrites: true }), db: testUserDb(root, OTHER) };

    await answerUser(ALLOWED, asBia, ASK);

    expect((await root.category.findMany()).map((c) => c.userId)).toEqual([OTHER]);
  });
});
