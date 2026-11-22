import { describe, expect, it } from "vitest";
import { MAX_TURNS, MAX_TURN_LENGTH, parseHistory } from "./history";

const user = (text = "oi") => ({ role: "user", text });
const assistant = (text = "olá") => ({ role: "assistant", text });
const codeOf = (input: unknown): string | undefined => {
  const result = parseHistory(input);
  return result.ok ? undefined : result.error.code;
};

describe("parseHistory", () => {
  it("accepts a conversation that starts and ends with the owner, trimming the text", () => {
    const result = parseHistory([user(" quanto tenho? "), assistant(), user("e amanhã?")]);
    expect(result).toEqual({ ok: true, value: [user("quanto tenho?"), assistant(), user("e amanhã?")] });
  });

  it("rejects an empty list, an empty message and anything that is not a turn", () => {
    for (const input of [[], [user("   ")], [{ role: "system", text: "x" }], "oi", null, [{ role: "user" }]]) {
      expect(codeOf(input)).toBe("invalid_chat_history");
    }
  });

  it("rejects a message above the length limit", () => {
    expect(codeOf([user("a".repeat(MAX_TURN_LENGTH))])).toBeUndefined();
    expect(codeOf([user("a".repeat(MAX_TURN_LENGTH + 1))])).toBe("invalid_chat_history");
  });

  it("rejects a conversation that starts or ends with the assistant", () => {
    expect(codeOf([assistant(), user()])).toBe("invalid_chat_history");
    expect(codeOf([user(), assistant()])).toBe("invalid_chat_history");
  });

  it("asks for a new conversation above the turn limit", () => {
    const turns = Array.from({ length: MAX_TURNS + 1 }, (_, i) => (i % 2 === 0 ? user() : assistant()));
    expect(codeOf(turns)).toBe("chat_too_long");
    expect(codeOf(turns.slice(0, MAX_TURNS - 1))).toBeUndefined();
  });
});
