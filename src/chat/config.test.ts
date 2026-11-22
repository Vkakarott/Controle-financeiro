import { describe, expect, it } from "vitest";
import { CHAT_NOT_ALLOWED_MESSAGE, CHAT_UNAVAILABLE_MESSAGE, accessMessage, chatAccess, chatConfig } from "./config";

const ENV = {
  ANTHROPIC_API_KEY: "key",
  CHAT_MODEL: "claude-opus-5-5",
  CHAT_ALLOW_WRITES: false,
  CHAT_MESSAGES_PER_HOUR: 20,
  CHAT_TOKENS_PER_DAY: 150_000,
  CHAT_TOKENS_PER_MESSAGE: 60_000,
  CHAT_MAX_OUTPUT_TOKENS: 2000,
};

describe("chatConfig", () => {
  it("is disabled without an API key", () => {
    expect(chatConfig({ ...ENV, ANTHROPIC_API_KEY: undefined })).toEqual({ enabled: false });
  });

  it("carries the key, the model, the write switch and the limits when enabled", () => {
    expect(chatConfig(ENV)).toEqual({
      enabled: true,
      apiKey: "key",
      model: "claude-opus-5-5",
      allowWrites: false,
      limits: { messagesPerHour: 20, tokensPerDay: 150_000, tokensPerMessage: 60_000 },
      maxOutputTokens: 2000,
    });
  });
});

describe("chatAccess", () => {
  const config = chatConfig(ENV);

  it("is off for everyone without a key, enabled account or not", () => {
    expect(chatAccess({ enabled: false }, true)).toBe("off");
    expect(chatAccess({ enabled: false }, false)).toBe("off");
  });

  it("allows only an account the operator enabled", () => {
    expect(chatAccess(config, true)).toBe("allowed");
    expect(chatAccess(config, false)).toBe("not_allowed");
  });

  it("has a message for each refusal", () => {
    expect(accessMessage("off")).toBe(CHAT_UNAVAILABLE_MESSAGE);
    expect(accessMessage("not_allowed")).toBe(CHAT_NOT_ALLOWED_MESSAGE);
  });
});
