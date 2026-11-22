import { describe, expect, it } from "vitest";
import type { ModelRequest } from "./conversation";
import { FRAMING_ALLOWANCE, reservationFor, tokensOf } from "./metering";
import { costing, reply, text } from "./testing";

const REQUEST: ModelRequest = { system: "sistema", tools: [], messages: [{ role: "user", content: "oi" }] };

describe("reservationFor", () => {
  const bytes = (request: ModelRequest): number => Buffer.byteLength(JSON.stringify([request.system, request.tools, request.messages]), "utf8");

  it("is one token per byte of the request, plus the framing allowance and the answer ceiling", () => {
    expect(reservationFor(REQUEST, 2000)).toBe(bytes(REQUEST) + FRAMING_ALLOWANCE + 2000);
    expect(reservationFor(REQUEST, 4000)).toBe(reservationFor(REQUEST, 2000) + 2000);
  });

  it("counts bytes, not characters: accents, emoji and other scripts reserve their full size", () => {
    const saying = (content: string): ModelRequest => ({ ...REQUEST, messages: [{ role: "user", content }] });
    const base = reservationFor(saying(""), 2000);

    expect(reservationFor(saying("a".repeat(100)), 2000) - base).toBe(100);
    expect(reservationFor(saying("ç".repeat(100)), 2000) - base).toBe(200);
    expect(reservationFor(saying("日".repeat(100)), 2000) - base).toBe(300);
    expect(reservationFor(saying("💸".repeat(100)), 2000) - base).toBe(400);
    // 100 emoji are 200 UTF-16 units; half the JSON length would have reserved 100 tokens for them.
    expect("💸".repeat(100)).toHaveLength(200);
  });

  it("is never below the characters of the request, the cheapest any tokenizer could be per token", () => {
    const mixed: ModelRequest = { system: "Você é um assistente 🤖", tools: REQUEST.tools, messages: [{ role: "user", content: "quanto gastei em café ☕ e pão 🥖?" }] };
    expect(reservationFor(mixed, 0)).toBeGreaterThan([...JSON.stringify([mixed.system, mixed.tools, mixed.messages])].length);
  });
});

describe("tokensOf", () => {
  it("adds input, output and cached tokens, and is zero without usage", () => {
    const billed = { ...reply("end_turn", text("oi")), usage: { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 3, cache_read_input_tokens: 2 } };
    expect(tokensOf(billed as never)).toBe(20);
    expect(tokensOf(costing(7, reply("end_turn", text("oi"))))).toBe(7);
    expect(tokensOf(reply("end_turn", text("oi")))).toBe(0);
  });
});
