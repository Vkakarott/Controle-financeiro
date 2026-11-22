import { describe, expect, it } from "vitest";
import { parseEnv } from "./env";

const valid = {
  DATABASE_URL: "postgresql://u:p@localhost:5432/db",
  AUTH_SECRET: "a-secret-with-enough-length",
};

describe("parseEnv", () => {
  it("accepts the required variables and applies defaults", () => {
    const env = parseEnv(valid);
    expect(env.LOG_LEVEL).toBe("info");
    expect(env.DIRECT_URL).toBeUndefined();
  });

  it("fails naming the missing variable", () => {
    expect(() => parseEnv({ AUTH_SECRET: valid.AUTH_SECRET })).toThrow(/DATABASE_URL/);
  });

  it("rejects a short auth secret", () => {
    expect(() => parseEnv({ ...valid, AUTH_SECRET: "short" })).toThrow(/AUTH_SECRET/);
  });

  it("rejects an unknown log level", () => {
    expect(() => parseEnv({ ...valid, LOG_LEVEL: "loud" })).toThrow(/LOG_LEVEL/);
  });

  it("trusts no proxy unless told to", () => {
    expect(parseEnv(valid).TRUSTED_PROXY_HOPS).toBe(0);
    expect(parseEnv({ ...valid, TRUSTED_PROXY_HOPS: "" }).TRUSTED_PROXY_HOPS).toBe(0);
    expect(parseEnv({ ...valid, TRUSTED_PROXY_HOPS: "2" }).TRUSTED_PROXY_HOPS).toBe(2);
  });

  it("rejects a trusted proxy count that is not a small whole number", () => {
    for (const value of ["true", "-1", "1.5", "11"]) {
      expect(() => parseEnv({ ...valid, TRUSTED_PROXY_HOPS: value })).toThrow(/TRUSTED_PROXY_HOPS/);
    }
  });

  it("leaves the chat off, read-only and on the default model unless configured", () => {
    const env = parseEnv({ ...valid, ANTHROPIC_API_KEY: "", CHAT_MODEL: " ", CHAT_ALLOW_WRITES: "" });
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env.CHAT_MODEL).toBe("claude-opus-5-5");
    expect(env.CHAT_ALLOW_WRITES).toBe(false);
  });

  it("has conservative chat spending limits by default and reads other ones", () => {
    expect(parseEnv(valid)).toMatchObject({ CHAT_MESSAGES_PER_HOUR: 20, CHAT_TOKENS_PER_DAY: 150_000, CHAT_TOKENS_PER_MESSAGE: 60_000, CHAT_MAX_OUTPUT_TOKENS: 2000 });
    expect(parseEnv({ ...valid, CHAT_MESSAGES_PER_HOUR: "5", CHAT_TOKENS_PER_DAY: "50000", CHAT_MAX_OUTPUT_TOKENS: "1000" })).toMatchObject({
      CHAT_MESSAGES_PER_HOUR: 5,
      CHAT_TOKENS_PER_DAY: 50_000,
      CHAT_MAX_OUTPUT_TOKENS: 1000,
    });
    expect(parseEnv({ ...valid, CHAT_TOKENS_PER_MESSAGE: "20000" }).CHAT_TOKENS_PER_MESSAGE).toBe(20_000);
    for (const bad of [{ CHAT_MESSAGES_PER_HOUR: "0" }, { CHAT_TOKENS_PER_DAY: "abc" }, { CHAT_TOKENS_PER_MESSAGE: "10" }, { CHAT_MAX_OUTPUT_TOKENS: "100000" }]) {
      expect(() => parseEnv({ ...valid, ...bad })).toThrow(/CHAT_/);
    }
  });

  it("reads the chat settings", () => {
    const env = parseEnv({ ...valid, ANTHROPIC_API_KEY: " key ", CHAT_MODEL: "claude-haiku-5-5", CHAT_ALLOW_WRITES: "true" });
    expect(env).toMatchObject({ ANTHROPIC_API_KEY: "key", CHAT_MODEL: "claude-haiku-5-5", CHAT_ALLOW_WRITES: true });
  });

  it("rejects a write switch that is not true or false", () => {
    expect(() => parseEnv({ ...valid, CHAT_ALLOW_WRITES: "yes" })).toThrow(/CHAT_ALLOW_WRITES/);
  });
});
