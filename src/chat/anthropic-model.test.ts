import { describe, expect, it } from "vitest";
import { buildParams } from "./anthropic-model";
import type { ModelRequest } from "./conversation";

const REQUEST: ModelRequest = {
  system: "sistema",
  tools: [{ name: "get_summary", description: "Resumo", input_schema: { type: "object" } }],
  messages: [{ role: "user", content: "oi" }],
};

describe("buildParams", () => {
  it("sends the model, the prompt, the tools and the messages with a token ceiling", () => {
    expect(buildParams("claude-haiku-5-5", REQUEST)).toEqual({
      model: "claude-haiku-5-5",
      max_tokens: 16000,
      system: "sistema",
      tools: REQUEST.tools,
      messages: REQUEST.messages,
    });
  });

  it("opts into the server-side refusal fallback only on the default model", () => {
    expect(buildParams("claude-opus-5-5", REQUEST)).toMatchObject({ betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" });
    expect(buildParams("claude-haiku-5-5", REQUEST)).not.toHaveProperty("fallbacks");
  });
});
