import Anthropic from "@anthropic-ai/sdk";
import type { UserDb } from "@/server/db/user-db";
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

/**
 * The most one call can cost, known before making it: the whole answer ceiling, plus the input
 * counted generously (one token for every two characters of the request; real text takes three or
 * more characters per token).
 */
export function reservationFor(request: ModelRequest, maxOutputTokens: number): number {
  const input = JSON.stringify([request.system, request.tools, request.messages]).length;
  return Math.ceil(input / 2) + maxOutputTokens;
}

// An HTTP error answer means the API refused the request and generated nothing. Anything else (a
// timeout, a dropped connection) may have been billed, so the reservation is kept.
const refusedByApi = (error: unknown): boolean => error instanceof Anthropic.APIError && typeof error.status === "number";

export interface Budget {
  db: UserDb;
  tokensPerDay: number;
  maxOutputTokens: number;
  now: () => Date;
}

/**
 * Wraps the model so that no call reaches the API without its worst-case cost reserved in the
 * user's day first. After the call the reservation is replaced by the real cost.
 */
export function meteredModel(model: ChatModel, budget: Budget): ChatModel {
  let callsMade = 0;
  return {
    async respond(request) {
      const reserved = reservationFor(request, budget.maxOutputTokens);
      const reservedAt = budget.now();
      if (!(await reserveTokens(budget.db, reserved, budget.tokensPerDay, reservedAt))) throw new BudgetExhausted(callsMade);
      try {
        const reply = await model.respond(request);
        callsMade += 1;
        await settleTokens(budget.db, reserved, tokensOf(reply), reservedAt);
        return reply;
      } catch (error) {
        if (refusedByApi(error)) await settleTokens(budget.db, reserved, 0, reservedAt);
        throw error;
      }
    },
  };
}
