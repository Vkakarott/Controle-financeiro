import { randomUUID } from "node:crypto";
import type { UserDb } from "@/server/db/user-db";

export interface UsageLimits {
  messagesPerHour: number;
  tokensPerDay: number;
}

export type Admission = "ok" | "too_many_messages" | "out_of_tokens";

export const USAGE_MESSAGES: Record<Exclude<Admission, "ok">, string> = {
  too_many_messages: "Você atingiu o limite de mensagens do chat nesta hora. Tente de novo mais tarde.",
  out_of_tokens: "Você atingiu o limite diário de uso do chat. Ele volta amanhã.",
};

// When the day runs out between two model calls of the same message.
export const OUT_OF_TOKENS_MIDWAY_MESSAGE = "Você atingiu o limite diário de uso do chat no meio desta resposta, que ficou incompleta. Ele volta amanhã.";

// Periods are UTC: "h:2026-11-22T18" and "d:2026-11-22".
export const hourOf = (now: Date): string => `h:${now.toISOString().slice(0, 13)}`;
export const dayOf = (now: Date): string => `d:${now.toISOString().slice(0, 10)}`;

const DAY_MS = 24 * 60 * 60 * 1000;

// Counters of past hours and days are of no use; two days are kept for inspection.
async function prune(db: UserDb, now: Date): Promise<void> {
  const cutoff = new Date(now.getTime() - 2 * DAY_MS);
  await db.chatUsage.deleteMany({
    where: { OR: [{ period: { startsWith: "h:", lt: hourOf(cutoff) } }, { period: { startsWith: "d:", lt: dayOf(cutoff) } }] },
  });
}

/** Tokens counted in the user's day: what was spent plus what is reserved for calls in flight. */
export async function tokensToday(db: UserDb, now: Date): Promise<number> {
  const row = await db.chatUsage.findUnique({ where: { userId_period: { userId: db.$userId, period: dayOf(now) } } });
  return row?.tokens ?? 0;
}

/**
 * Counts one message for the user, unless a limit is already reached. The hourly count is one
 * atomic upsert that only increments below the limit, so parallel messages on any number of
 * instances cannot get past it. A refused message is not counted.
 */
export async function admitMessage(db: UserDb, limits: UsageLimits, now: Date): Promise<Admission> {
  await releaseExpiredHolds(db, now);
  if ((await tokensToday(db, now)) >= limits.tokensPerDay) return "out_of_tokens";
  if (limits.messagesPerHour < 1) return "too_many_messages";

  const counted = await db.$queryRaw<{ messages: number }[]>`
    INSERT INTO "ChatUsage" AS u ("userId", "period", "messages", "tokens")
    VALUES (${db.$userId}, ${hourOf(now)}, 1, 0)
    ON CONFLICT ("userId", "period") DO UPDATE SET "messages" = u."messages" + 1
      WHERE u."messages" < ${limits.messagesPerHour}
    RETURNING "messages"`;
  if (counted.length === 0) return "too_many_messages";
  await prune(db, now);
  return "ok";
}

// How long a reservation counts when its call never reports back (the process died, or the call
// timed out and nobody knows whether it was billed). A call itself is cut off after two minutes.
export const HOLD_TTL_MS = 15 * 60 * 1000;

/**
 * Stops counting the reservations whose time is up: removes them and takes their tokens out of the
 * day they were counted in. One statement, so two requests cannot release the same one twice.
 */
export async function releaseExpiredHolds(db: UserDb, now: Date): Promise<void> {
  await db.$executeRaw`
    WITH due AS (
      DELETE FROM "ChatHold" WHERE "userId" = ${db.$userId} AND "releaseAt" <= ${now}::timestamp(3)
      RETURNING "period", "tokens"
    ), sums AS (
      SELECT "period", sum("tokens")::int AS total FROM due GROUP BY "period"
    )
    UPDATE "ChatUsage" u SET "tokens" = GREATEST(0, u."tokens" - sums.total)
    FROM sums WHERE u."userId" = ${db.$userId} AND u."period" = sums."period"`;
}

/**
 * Sets `amount` tokens aside in the user's day, only if the day's total stays within `limit`, and
 * returns the reservation's id (null when it does not fit; nothing is reserved then). One atomic
 * statement: requests running in parallel, on any number of instances, cannot reserve more than
 * the limit between them. The reservation expires by itself after HOLD_TTL_MS.
 */
export async function reserveTokens(db: UserDb, amount: number, limit: number, now: Date): Promise<string | null> {
  const tokens = Math.max(0, Math.ceil(amount));
  if (tokens > limit) return null;
  await releaseExpiredHolds(db, now);
  const id = randomUUID();
  const releaseAt = new Date(now.getTime() + HOLD_TTL_MS);
  const rows = await db.$queryRaw<{ id: string }[]>`
    WITH granted AS (
      INSERT INTO "ChatUsage" AS u ("userId", "period", "messages", "tokens")
      VALUES (${db.$userId}, ${dayOf(now)}, 0, ${tokens})
      ON CONFLICT ("userId", "period") DO UPDATE SET "tokens" = u."tokens" + ${tokens}
        WHERE u."tokens" + ${tokens} <= ${limit}
      RETURNING 1
    )
    INSERT INTO "ChatHold" ("id", "userId", "period", "tokens", "releaseAt")
    SELECT ${id}, ${db.$userId}, ${dayOf(now)}, ${tokens}, ${releaseAt}::timestamp(3) FROM granted
    RETURNING "id"`;
  return rows.length > 0 ? id : null;
}

async function addToDay(db: UserDb, period: string, tokens: number): Promise<void> {
  await db.$executeRaw`
    INSERT INTO "ChatUsage" AS u ("userId", "period", "messages", "tokens")
    VALUES (${db.$userId}, ${period}, 0, ${tokens})
    ON CONFLICT ("userId", "period") DO UPDATE SET "tokens" = u."tokens" + ${tokens}`;
}

/**
 * Ends a reservation: removes it and leaves in the day what the call really cost (0 for a call
 * that was not billed). If the reservation had already expired and been released, the real cost
 * is simply added to the day.
 *
 * The guarantee for the daily limit: a call only starts with its reservation inside the limit, so
 * the day's total exceeds the limit only if a call costs more than it reserved, and then by exactly
 * that call's excess (one excess per call that was already running; with one message at a time,
 * one). The excess is recorded in full, never clamped away, so from then on every reservation and
 * every new message is refused until the next day.
 */
export async function settleTokens(db: UserDb, holdId: string, actual: number, now: Date): Promise<void> {
  const cost = Math.max(0, Math.round(actual));
  const corrected = await db.$executeRaw`
    WITH hold AS (
      DELETE FROM "ChatHold" WHERE "id" = ${holdId} AND "userId" = ${db.$userId}
      RETURNING "period", "tokens"
    )
    UPDATE "ChatUsage" u SET "tokens" = GREATEST(0, u."tokens" + ${cost} - hold."tokens")
    FROM hold WHERE u."userId" = ${db.$userId} AND u."period" = hold."period"`;
  if (corrected === 0 && cost > 0) await addToDay(db, dayOf(now), cost);
}
