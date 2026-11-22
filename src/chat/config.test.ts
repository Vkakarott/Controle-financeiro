import { describe, expect, it } from "vitest";
import { CHAT_NOT_ALLOWED_MESSAGE, CHAT_UNAVAILABLE_MESSAGE, accessMessage, chatAccess, chatConfig, type ChatConfig } from "./config";

const ENV = {
  ANTHROPIC_API_KEY: "key",
  CHAT_MODEL: "claude-opus-5-5",
  CHAT_ALLOW_WRITES: false,
  CHAT_ALLOWED_EMAILS: ["dono@example.com"],
  CHAT_MESSAGES_PER_HOUR: 20,
  CHAT_TOKENS_PER_DAY: 150_000,
  CHAT_MAX_OUTPUT_TOKENS: 2000,
};

describe("chatConfig", () => {
  it("is disabled without an API key", () => {
    expect(chatConfig({ ...ENV, ANTHROPIC_API_KEY: undefined })).toEqual({ enabled: false });
  });

  it("carries the key, the model, the write switch, the allowed accounts and the limits when enabled", () => {
    expect(chatConfig(ENV)).toEqual({
      enabled: true,
      apiKey: "key",
      model: "claude-opus-5-5",
      allowWrites: false,
      allowedEmails: ["dono@example.com"],
      limits: { messagesPerHour: 20, tokensPerDay: 150_000 },
      maxOutputTokens: 2000,
    });
  });
});

describe("chatAccess", () => {
  const config = chatConfig(ENV);

  it("is off for everyone without a key", () => {
    expect(chatAccess({ enabled: false }, "dono@example.com")).toBe("off");
  });

  it("allows only the listed accounts, ignoring case and spaces", () => {
    expect(chatAccess(config, " Dono@Example.com ")).toBe("allowed");
    expect(chatAccess(config, "outra@example.com")).toBe("not_allowed");
  });

  it("allows no one when the list is empty", () => {
    const nobody: ChatConfig = { ...chatConfig(ENV), ...{ allowedEmails: [] } } as ChatConfig;
    expect(chatAccess(nobody, "dono@example.com")).toBe("not_allowed");
  });

  it("has a message for each refusal", () => {
    expect(accessMessage("off")).toBe(CHAT_UNAVAILABLE_MESSAGE);
    expect(accessMessage("not_allowed")).toBe(CHAT_NOT_ALLOWED_MESSAGE);
  });
});
