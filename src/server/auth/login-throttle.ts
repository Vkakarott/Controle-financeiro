import type { PrismaClient } from "@/generated/prisma/client";

export interface ThrottlePolicy {
  /** Attempts allowed inside one window; the next one locks the key. */
  limit: number;
  windowMs: number;
  lockMs: number;
}

const MINUTE = 60 * 1000;

// Per account: guards the owner's password against guessing from many addresses.
export const ACCOUNT_POLICY: ThrottlePolicy = { limit: 5, windowMs: 15 * MINUTE, lockMs: 15 * MINUTE };
// Per address: bounds the guesses and the rows a single client can cause. It does not bound the
// work: a locked attempt still pays for the password comparison (see authorize-sign-in.ts).
export const IP_POLICY: ThrottlePolicy = { limit: 20, windowMs: 15 * MINUTE, lockMs: 60 * MINUTE };

// Rows idle for longer than this are deleted after a successful sign-in.
const STALE_AFTER_MS = 24 * 60 * MINUTE;

export interface AttemptVerdict {
  allowed: boolean;
  lockedUntil: Date | null;
}

/**
 * Counts one attempt for `key` and says whether it may proceed. The attempt is counted before the
 * password is checked, in a single atomic upsert, so parallel requests on any number of instances
 * cannot get past the limit. A locked key stays locked (and uncounted) until `lockedUntil`; after
 * that, or after the window ends, counting starts over.
 */
export async function registerAttempt(
  db: PrismaClient,
  key: string,
  policy: ThrottlePolicy,
  now: Date,
): Promise<AttemptVerdict> {
  const windowCutoff = new Date(now.getTime() - policy.windowMs);
  const lockUntil = new Date(now.getTime() + policy.lockMs);
  const rows = await db.$queryRaw<{ lockedUntil: Date | null }[]>`
    INSERT INTO "LoginThrottle" AS t ("key", "attempts", "windowStart", "lockedUntil")
    VALUES (${key}, 1, ${now}::timestamp(3), NULL)
    ON CONFLICT ("key") DO UPDATE SET
      "attempts" = CASE
        WHEN t."lockedUntil" > ${now}::timestamp(3) THEN t."attempts"
        WHEN t."lockedUntil" IS NOT NULL OR t."windowStart" <= ${windowCutoff}::timestamp(3) THEN 1
        ELSE t."attempts" + 1 END,
      "windowStart" = CASE
        WHEN t."lockedUntil" > ${now}::timestamp(3) THEN t."windowStart"
        WHEN t."lockedUntil" IS NOT NULL OR t."windowStart" <= ${windowCutoff}::timestamp(3) THEN ${now}::timestamp(3)
        ELSE t."windowStart" END,
      "lockedUntil" = CASE
        WHEN t."lockedUntil" > ${now}::timestamp(3) THEN t."lockedUntil"
        WHEN t."lockedUntil" IS NULL AND t."windowStart" > ${windowCutoff}::timestamp(3)
          AND t."attempts" + 1 > ${policy.limit} THEN ${lockUntil}::timestamp(3)
        ELSE NULL END
    RETURNING "lockedUntil"`;
  const lockedUntil = rows[0]?.lockedUntil ?? null;
  return { allowed: lockedUntil === null, lockedUntil };
}

/** Forgets the attempts of these keys (after a successful sign-in). */
export async function clearAttempts(db: PrismaClient, keys: string[]): Promise<void> {
  await db.loginThrottle.deleteMany({ where: { key: { in: keys } } });
}

/** Deletes rows that no longer lock anything and have been idle for a day. */
export async function pruneStaleAttempts(db: PrismaClient, now: Date): Promise<void> {
  const cutoff = new Date(now.getTime() - STALE_AFTER_MS);
  await db.loginThrottle.deleteMany({
    where: { windowStart: { lt: cutoff }, OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }] },
  });
}
