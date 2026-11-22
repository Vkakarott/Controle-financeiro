import { describe, expect, it } from "vitest";
import { chatConfig } from "./config";

describe("chatConfig", () => {
  it("is disabled without an API key", () => {
    expect(chatConfig({ ANTHROPIC_API_KEY: undefined, CHAT_MODEL: "claude-opus-5-5", CHAT_ALLOW_WRITES: true })).toEqual({ enabled: false });
  });

  it("carries the key, the model and the write switch when enabled", () => {
    expect(chatConfig({ ANTHROPIC_API_KEY: "key", CHAT_MODEL: "claude-opus-5-5", CHAT_ALLOW_WRITES: false })).toEqual({
      enabled: true,
      apiKey: "key",
      model: "claude-opus-5-5",
      allowWrites: false,
    });
  });
});
