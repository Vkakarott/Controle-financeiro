import { describe, expect, it } from "vitest";
import type { ModelRequest } from "./conversation";
import { reservationFor, tokensOf } from "./metering";
import { costing, reply, text } from "./testing";

const REQUEST: ModelRequest = { system: "sistema", tools: [], messages: [{ role: "user", content: "oi" }] };

describe("reservationFor", () => {
  it("is the answer ceiling plus half a token per character of the request, rounded up", () => {
    const characters = JSON.stringify([REQUEST.system, REQUEST.tools, REQUEST.messages]).length;
    expect(reservationFor(REQUEST, 2000)).toBe(Math.ceil(characters / 2) + 2000);
  });

  it("grows with the conversation and with the answer ceiling", () => {
    const longer: ModelRequest = { ...REQUEST, messages: [...REQUEST.messages, { role: "assistant", content: "x".repeat(1000) }] };
    expect(reservationFor(longer, 2000)).toBeGreaterThanOrEqual(reservationFor(REQUEST, 2000) + 500);
    expect(reservationFor(REQUEST, 4000)).toBe(reservationFor(REQUEST, 2000) + 2000);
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
