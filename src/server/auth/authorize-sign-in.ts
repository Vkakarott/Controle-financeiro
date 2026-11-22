import type { PrismaClient } from "@/generated/prisma/client";
import { logger } from "@/server/logger";
import {
  ACCOUNT_POLICY,
  IP_POLICY,
  clearAttempts,
  pruneStaleAttempts,
  registerAttempt,
} from "./login-throttle";
import { emailSchema, verifyCredentials, type AuthenticatedUser } from "./verify-credentials";

export type SignInOutcome =
  | { status: "ok"; user: AuthenticatedUser }
  | { status: "invalid" }
  | { status: "throttled" };

function accountKey(input: unknown): string | null {
  const email = emailSchema.safeParse((input as { email?: unknown } | null | undefined)?.email);
  return email.success ? `account:${email.data}` : null;
}

type RefusalReason = "ip_limit" | "account_limit";

// Counts the attempt for the address and, if the e-mail is well formed, for the account. A locked
// address does not count against the account, so one client cannot lock the owner out faster.
async function refusal(
  db: PrismaClient,
  ipKey: string,
  account: string | null,
  now: Date,
): Promise<RefusalReason | null> {
  if (!(await registerAttempt(db, ipKey, IP_POLICY, now)).allowed) return "ip_limit";
  if (account && !(await registerAttempt(db, account, ACCOUNT_POLICY, now)).allowed) return "account_limit";
  return null;
}

/**
 * Sign-in with attempt limits per address and per account. A throttled attempt does not check the
 * password at all. A successful one clears both counters. Why an attempt was refused goes only to
 * the log, without the e-mail or the address.
 */
export async function authorizeSignIn(
  db: PrismaClient,
  credentials: unknown,
  ip: string,
  now: Date,
): Promise<SignInOutcome> {
  const ipKey = `ip:${ip}`;
  const account = accountKey(credentials);
  const reason = await refusal(db, ipKey, account, now);
  if (reason) {
    logger.warn({ reason }, "Sign-in attempt refused by the attempt limit");
    return { status: "throttled" };
  }

  const user = await verifyCredentials(db, credentials);
  if (!user) return { status: "invalid" };

  await clearAttempts(db, account ? [ipKey, account] : [ipKey]);
  await pruneStaleAttempts(db, now);
  return { status: "ok", user };
}

/**
 * What the client is allowed to learn: the user, or nothing. A throttled attempt and a wrong
 * password are the same answer, so the response does not reveal that a limit was hit.
 */
export function clientVisibleUser(outcome: SignInOutcome): AuthenticatedUser | null {
  return outcome.status === "ok" ? outcome.user : null;
}
