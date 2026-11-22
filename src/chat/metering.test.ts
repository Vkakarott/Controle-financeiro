import { describe, expect, it, vi } from "vitest";
import { logger } from "@/server/logger";
import { CLIENT_OPTIONS, TIMEOUT_MS } from "./anthropic-model";
import { MAX_MODEL_CALLS, type ModelRequest } from "./conversation";
import { FRAMING_ALLOWANCE, MessageBudget, reservationFor, tokensOf } from "./metering";
import { costing, reply, text } from "./testing";
import { HOLD_TTL_MS } from "./usage";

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

describe("MessageBudget", () => {
  it("lets a call start only while its worst case fits in what the message has left", () => {
    const worst = new MessageBudget(0, 2000).worstCase(REQUEST);
    const budget = new MessageBudget(2 * worst - 1, 2000);

    expect(budget.fits(worst)).toBe(true);
    budget.record(worst, worst);
    expect(budget.fits(worst)).toBe(false);
    expect(new MessageBudget(worst - 1, 2000).fits(worst)).toBe(false);
  });

  it("counts the real cost of a call, and never more than its worst case", () => {
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => undefined);
    const budget = new MessageBudget(100_000, 2000);

    budget.record(5000, 1200);
    expect(budget.spent).toBe(1200);
    expect(warn).not.toHaveBeenCalled();

    budget.record(5000, 5700);
    expect(budget.spent).toBe(6200);
    expect(budget.callsMade).toBe(2);
    expect(warn.mock.calls).toEqual([[{ excess: 700 }, "chat call cost more than its worst case"]]);
    warn.mockRestore();
  });

  it("can never have spent more than it was granted, as long as calls only start when they fit", () => {
    vi.spyOn(logger, "warn").mockImplementation(() => undefined);
    const budget = new MessageBudget(20_000, 2000);
    const worst = budget.worstCase(REQUEST);
    // Every call reports a cost far above its worst case.
    while (budget.fits(worst)) budget.record(worst, worst * 10);

    expect(budget.callsMade).toBeGreaterThan(0);
    expect(budget.spent).toBeLessThanOrEqual(budget.granted);
    vi.restoreAllMocks();
  });

  it("counts a call in doubt against what is left", () => {
    const budget = new MessageBudget(10_000, 2000);
    budget.inDoubt = 9000;
    expect(budget.fits(1001)).toBe(false);
    expect(budget.fits(1000)).toBe(true);
  });
});

describe("timing", () => {
  it("a message whose calls all time out still ends before its reservation expires", () => {
    expect(MAX_MODEL_CALLS * TIMEOUT_MS).toBeLessThan(HOLD_TTL_MS);
    expect(CLIENT_OPTIONS.timeout).toBe(TIMEOUT_MS);
  });
});
