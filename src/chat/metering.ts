import Anthropic from "@anthropic-ai/sdk";
import type { UserDb } from "@/server/db/user-db";
import { logger } from "@/server/logger";
import type { ChatModel, ModelRequest } from "./conversation";
import { reserveTokens, settleTokens } from "./usage";

type Reply = Anthropic.Beta.BetaMessage;

/** Thrown instead of calling the API when the user's day cannot cover the call. */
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

export interface Budget {
  db: UserDb;
  tokensPerDay: number;
  maxOutputTokens: number;
  now: () => Date;
}

/**
 * Wraps the model so that no call reaches the API without its worst-case cost reserved in the
 * user's day first. When the call ends, the reservation is replaced by the real cost.
 */
export function meteredModel(model: ChatModel, budget: Budget): ChatModel {
  let callsMade = 0;
  return {
    async respond(request) {
      const reserved = reservationFor(request, budget.maxOutputTokens);
      const hold = await reserveTokens(budget.db, reserved, budget.tokensPerDay, budget.now());
      if (!hold) throw new BudgetExhausted(callsMade);
      try {
        const reply = await model.respond(request);
        callsMade += 1;
        await settle(budget, hold, reserved, tokensOf(reply));
        return reply;
      } catch (error) {
        // A call that was not billed gives its reservation back at once. One in doubt keeps it, but
        // only until it expires (HOLD_TTL_MS), not for the rest of the day.
        if (!mayHaveBeenBilled(error)) await settleTokens(budget.db, hold, 0, budget.now());
        throw error;
      }
    },
  };
}

async function settle(budget: Budget, hold: string, reserved: number, actual: number): Promise<void> {
  // Should not happen (the reservation is an upper bound). If it does, the excess is recorded in
  // full and the log says so; see settleTokens for what that means for the limit.
  if (actual > reserved) logger.warn({ excess: actual - reserved }, "chat call cost more than its reservation");
  await settleTokens(budget.db, hold, actual, budget.now());
}
