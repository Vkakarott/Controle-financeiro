import Anthropic from "@anthropic-ai/sdk";
import { logger } from "@/server/logger";
import type { ChatModel, ModelRequest } from "./conversation";

type Reply = Anthropic.Beta.BetaMessage;

/** Thrown instead of calling the API when the budget cannot cover the call. */
export class BudgetExhausted extends Error {
  /** Model calls of this message that were already made (and paid for). */
  constructor(readonly callsMade: number) {
    super("chat token budget exhausted");
  }
}

// Everything a call was billed for: input (cached or not) and output.
export function tokensOf(reply: Reply): number {
  const usage = reply.usage;
  if (!usage) return 0;
  return usage.input_tokens + usage.output_tokens + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0);
}

// Tokens the API adds around the request that are not in its bytes (message framing, the hidden
// instructions that come with tool use).
export const FRAMING_ALLOWANCE = 1000;

/**
 * An upper bound for what one call can cost, known before making it:
 * - input: one token per UTF-8 byte of the whole request (a token is never shorter than one byte,
 *   whatever the script or emoji), plus the framing allowance;
 * - output: the whole answer ceiling.
 * It is deliberately far above the usual cost; the difference is given back when the call ends.
 */
export function reservationFor(request: ModelRequest, maxOutputTokens: number): number {
  return Buffer.byteLength(JSON.stringify([request.system, request.tools, request.messages]), "utf8") + FRAMING_ALLOWANCE + maxOutputTokens;
}

// Whether a failed call may have been billed. Only a call that was sent and got no answer in time
// (or was aborted while waiting) is in doubt: the API may have finished it. Everything else was not
// billed: an HTTP error answer, a connection that could not be made or broke, an error of our own.
function mayHaveBeenBilled(error: unknown): boolean {
  return error instanceof Anthropic.APIConnectionTimeoutError || error instanceof Anthropic.APIUserAbortError;
}

/**
 * What one message may spend, and what it has spent so far. The whole amount was reserved in the
 * user's day before the first call, so the message cannot cost the day more than `granted`.
 */
export class MessageBudget {
  spent = 0;
  /** The worst case of a call that timed out: it may have been billed. */
  inDoubt = 0;
  callsMade = 0;

  constructor(
    readonly granted: number,
    readonly maxOutputTokens: number,
  ) {}

  worstCase(request: ModelRequest): number {
    return reservationFor(request, this.maxOutputTokens);
  }

  /** A call may start only if its worst case still fits in what the message has left. */
  fits(worst: number): boolean {
    return this.spent + this.inDoubt + worst <= this.granted;
  }

  /** Counts a finished call: its real cost, never more than its worst case. */
  record(worst: number, actual: number): void {
    // Should not happen (the worst case is an upper bound). If it does, the log says so and the
    // count stays at the worst case: the daily limit is not exceeded in the count.
    if (actual > worst) logger.warn({ excess: actual - worst }, "chat call cost more than its worst case");
    this.spent += Math.min(actual, worst);
    this.callsMade += 1;
  }
}

/**
 * Wraps the model so that a call only reaches the API while its worst case fits in the message's
 * reservation. Nothing here touches the database: the reservation was made before the first call
 * and is settled once, when the message ends (answer.ts).
 */
export function meteredModel(model: ChatModel, budget: MessageBudget): ChatModel {
  return {
    async respond(request) {
      const worst = budget.worstCase(request);
      if (!budget.fits(worst)) throw new BudgetExhausted(budget.callsMade);
      try {
        const reply = await model.respond(request);
        budget.record(worst, tokensOf(reply));
        return reply;
      } catch (error) {
        // A call that was not billed costs nothing. One in doubt counts at its worst case for a while.
        if (mayHaveBeenBilled(error)) budget.inDoubt += worst;
        throw error;
      }
    },
  };
}
