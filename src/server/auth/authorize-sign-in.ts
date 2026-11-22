import type { PrismaClient } from "@/generated/prisma/client";
import { logger } from "@/server/logger";
import { UNKNOWN_CLIENT, warnUnknownAddress } from "./client-ip";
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

// An unknown address is shared by every visitor, so counting it would let one person lock everybody
// out; it gets no per-address limit, only the per-account one.
function addressKey(ip: string): string | null {
  if (ip !== UNKNOWN_CLIENT) return `ip:${ip}`;
  warnUnknownAddress(logger);
  return null;
}

// Counts the attempt for the address (when known) and, if the e-mail is well formed, for the
// account. A locked address does not count against the account, so one client cannot lock a user
// out faster.
async function admit(db: PrismaClient, ipKey: string | null, account: string | null, now: Date): Promise<boolean> {
  if (ipKey && !(await registerAttempt(db, ipKey, IP_POLICY, now)).allowed) return false;
  if (account && !(await registerAttempt(db, account, ACCOUNT_POLICY, now)).allowed) return false;
  return true;
}

// The one log line for every refused attempt. It carries no fields on purpose: saying whether it was
// a wrong password or a limit would let the log tell apart what the response does not.
function refuse(status: "invalid" | "throttled"): SignInOutcome {
  logger.warn("Sign-in refused");
  return { status };
}

/**
 * Sign-in with attempt limits per address and per account (per account only when the address is
 * unknown). A successful one clears both counters.
 * A throttled attempt still looks the user up and compares the password, then throws the result
 * away: it costs the same as a wrong password, so response time does not reveal that a limit was
 * hit. Every refusal writes the same log line.
 */
export async function authorizeSignIn(
  db: PrismaClient,
  credentials: unknown,
  ip: string,
  now: Date,
): Promise<SignInOutcome> {
  const ipKey = addressKey(ip);
  const account = accountKey(credentials);
  const admitted = await admit(db, ipKey, account, now);
  // Runs before looking at `admitted` on purpose: see the note on timing above.
  const user = await verifyCredentials(db, credentials);
  if (!admitted) return refuse("throttled");
  if (!user) return refuse("invalid");

  await clearAttempts(db, [ipKey, account].filter((key) => key !== null));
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
