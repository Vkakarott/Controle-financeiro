import { describe, expect, it } from "vitest";
import { CLIENT_OPTIONS, buildParams } from "./anthropic-model";
import type { ModelRequest } from "./conversation";

const REQUEST: ModelRequest = {
  system: "sistema",
  tools: [{ name: "get_summary", description: "Resumo", input_schema: { type: "object" } }],
  messages: [{ role: "user", content: "oi" }],
};

describe("buildParams", () => {
  it("sends the model, the prompt, the tools and the messages with the configured answer ceiling", () => {
    expect(buildParams({ model: "claude-haiku-5-5", maxOutputTokens: 2000 }, REQUEST)).toEqual({
      model: "claude-haiku-5-5",
      max_tokens: 2000,
      system: "sistema",
      tools: REQUEST.tools,
      messages: REQUEST.messages,
    });
  });

  it("adds the refusal fallback and low effort only on the default model", () => {
    const params = buildParams({ model: "claude-opus-5-5", maxOutputTokens: 2000 }, REQUEST);
    expect(params).toMatchObject({ betas: ["server-side-fallback-2026-07-01"], fallbacks: "default", output_config: { effort: "low" }, max_tokens: 2000 });
    const other = buildParams({ model: "claude-haiku-5-5", maxOutputTokens: 2000 }, REQUEST);
    expect(other).not.toHaveProperty("fallbacks");
    expect(other).not.toHaveProperty("output_config");
  });
});

describe("client options", () => {
  it("never retries a failed call", () => {
    expect(CLIENT_OPTIONS.maxRetries).toBe(0);
  });
});
