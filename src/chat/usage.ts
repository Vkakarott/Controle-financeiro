import type { UserDb } from "@/server/db/user-db";

export interface UsageLimits {
  messagesPerHour: number;
  tokensPerDay: number;
  /** The most one message (all its model calls together) may spend. */
  tokensPerMessage: number;
}

export type Admission = "ok" | "too_many_messages" | "out_of_tokens";

export const USAGE_MESSAGES: Record<Exclude<Admission, "ok">, string> = {
  too_many_messages: "Você atingiu o limite de mensagens do chat nesta hora. Tente de novo mais tarde.",
  out_of_tokens: "Você atingiu o limite diário de uso do chat. Ele volta amanhã.",
};

// When the budget runs out between two model calls of the same message.
export const OUT_OF_TOKENS_MIDWAY_MESSAGE = "Você atingiu o limite diário de uso do chat no meio desta resposta, que ficou incompleta. Ele volta amanhã.";
export const MESSAGE_BUDGET_MESSAGE = "Esta resposta atingiu o limite de uso por mensagem e ficou incompleta. Peça algo mais específico.";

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

// How long a reservation counts when its message never reports back (the process died), or when a
// call timed out and nobody knows whether it was billed. It must outlast the longest possible
// message (every model call running into its timeout); a test checks that.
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

export interface MessageReservation {
  id: string;
  /** Tokens set aside for the message: the most it may spend. */
  granted: number;
}

interface ReservationRequest {
  /** What the message would like to have. */
  want: number;
  /** What it needs at least (the worst case of its first call); below this nothing is reserved. */
  min: number;
  limit: number;
}

/**
 * Sets tokens aside in the user's day for one whole message, before any of its model calls: `want`
 * if it fits in what is left of the day, otherwise what is left, and nothing if that is below
 * `min`. Runs under a lock on the user's day, so messages in parallel, on any number of instances,
 * can never hold more than the limit between them. The reservation expires by itself after
 * HOLD_TTL_MS.
 */
export async function reserveForMessage(db: UserDb, request: ReservationRequest, now: Date): Promise<MessageReservation | null> {
  await releaseExpiredHolds(db, now);
  const period = dayOf(now);
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`
      INSERT INTO "ChatUsage" ("userId", "period", "messages", "tokens") VALUES (${db.$userId}, ${period}, 0, 0)
      ON CONFLICT ("userId", "period") DO NOTHING`;
    const [day] = await tx.$queryRaw<{ tokens: number }[]>`
      SELECT "tokens" FROM "ChatUsage" WHERE "userId" = ${db.$userId} AND "period" = ${period} FOR UPDATE`;
    const granted = Math.min(Math.ceil(request.want), request.limit - day.tokens);
    if (granted < request.min || granted <= 0) return null;

    await tx.chatUsage.update({ where: { userId_period: { userId: db.$userId, period } }, data: { tokens: { increment: granted } } });
    const hold = await tx.chatHold.create({ data: { period, tokens: granted, releaseAt: new Date(now.getTime() + HOLD_TTL_MS) } });
    return { id: hold.id, granted };
  });
}

interface Settlement {
  /** What the message's calls cost. */
  spent: number;
  /** The worst case of a call whose outcome is unknown (it timed out): counted for HOLD_TTL_MS more. */
  inDoubt: number;
  limit: number;
}

/**
 * Ends a message's reservation, leaving in the day what the message cost. It only ever gives
 * tokens back: what stays counted is never more than what was reserved.
 *
 * The guarantee for the daily limit, exactly: the total counted for a day never exceeds the limit,
 * with any number of messages in parallel. Reservations are made under a lock and never exceed
 * what is left of the day; a model call only starts if its worst case still fits in its message's
 * reservation; and settling only lowers the count. What this does not cover is the real bill being
 * higher than the count: that needs a call to cost more than its worst case (one token per byte of
 * the request, plus a framing allowance and the answer ceiling), which is logged if it ever happens.
 */
export async function settleMessage(db: UserDb, holdId: string, settlement: Settlement, now: Date): Promise<void> {
  const spent = Math.max(0, Math.round(settlement.spent));
  await db.$transaction(async (tx) => {
    const [hold] = await tx.$queryRaw<{ period: string; tokens: number }[]>`
      DELETE FROM "ChatHold" WHERE "id" = ${holdId} AND "userId" = ${db.$userId} RETURNING "period", "tokens"`;
    // The reservation expired and was released before the message ended: count what fits below the limit.
    if (!hold) return void (await addWithinLimit(tx, db.$userId, dayOf(now), spent, settlement.limit));

    const counted = Math.min(spent, hold.tokens);
    const doubt = Math.min(Math.max(0, Math.round(settlement.inDoubt)), hold.tokens - counted);
    await tx.$executeRaw`
      UPDATE "ChatUsage" SET "tokens" = GREATEST(0, "tokens" - ${hold.tokens}::int + ${counted + doubt}::int)
      WHERE "userId" = ${db.$userId} AND "period" = ${hold.period}`;
    if (doubt > 0) await tx.chatHold.create({ data: { period: hold.period, tokens: doubt, releaseAt: new Date(now.getTime() + HOLD_TTL_MS) } });
  });
}

type RawTx = Pick<UserDb, "$executeRaw">;

async function addWithinLimit(tx: RawTx, userId: string, period: string, tokens: number, limit: number): Promise<void> {
  if (tokens <= 0) return;
  await tx.$executeRaw`
    INSERT INTO "ChatUsage" AS u ("userId", "period", "messages", "tokens") VALUES (${userId}, ${period}, 0, LEAST(${tokens}::int, ${limit}::int))
    ON CONFLICT ("userId", "period") DO UPDATE SET "tokens" = LEAST(GREATEST(u."tokens", ${limit}::int), u."tokens" + ${tokens}::int)`;
}
