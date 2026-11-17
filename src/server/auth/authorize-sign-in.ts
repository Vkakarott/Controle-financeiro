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

// Counts the attempt for the address and, if the e-mail is well formed, for the account. A locked
// address does not count against the account, so one client cannot lock the owner out faster.
async function admit(db: PrismaClient, ipKey: string, account: string | null, now: Date): Promise<boolean> {
  if (!(await registerAttempt(db, ipKey, IP_POLICY, now)).allowed) return false;
  if (account && !(await registerAttempt(db, account, ACCOUNT_POLICY, now)).allowed) return false;
  return true;
}

/**
 * Sign-in with attempt limits per address and per account. A throttled attempt does not check the
 * password at all. A successful one clears both counters.
 */
export async function authorizeSignIn(
  db: PrismaClient,
  credentials: unknown,
  ip: string,
  now: Date,
): Promise<SignInOutcome> {
  const ipKey = `ip:${ip}`;
  const account = accountKey(credentials);
  if (!(await admit(db, ipKey, account, now))) {
    logger.warn("Sign-in attempt refused by the attempt limit");
    return { status: "throttled" };
  }

  const user = await verifyCredentials(db, credentials);
  if (!user) return { status: "invalid" };

  await clearAttempts(db, account ? [ipKey, account] : [ipKey]);
  await pruneStaleAttempts(db, now);
  return { status: "ok", user };
}
