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

/** Tokens the user has spent today. */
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

/** Adds tokens to the user's day, atomically, and returns the day's total. */
export async function recordTokens(db: UserDb, tokens: number, now: Date): Promise<number> {
  const amount = Math.max(0, Math.round(tokens));
  const rows = await db.$queryRaw<{ tokens: number }[]>`
    INSERT INTO "ChatUsage" AS u ("userId", "period", "messages", "tokens")
    VALUES (${db.$userId}, ${dayOf(now)}, 0, ${amount})
    ON CONFLICT ("userId", "period") DO UPDATE SET "tokens" = u."tokens" + ${amount}
    RETURNING "tokens"`;
  return rows[0]?.tokens ?? amount;
}
