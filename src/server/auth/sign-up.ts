import bcrypt from "bcryptjs";
import { z } from "zod";
import type { PrismaClient } from "@/generated/prisma/client";
import { logger } from "@/server/logger";
import { UNKNOWN_CLIENT, warnUnknownAddress } from "./client-ip";
import { registerAttempt, type ThrottlePolicy } from "./login-throttle";
import { emailSchema } from "./verify-credentials";

// The same cost the sign-in compares against (see UNKNOWN_USER_HASH in verify-credentials.ts).
export const PASSWORD_HASH_COST = 12;
export const MIN_PASSWORD_LENGTH = 12;
// bcrypt ignores everything after 72 bytes: a longer password would be silently cut.
export const MAX_PASSWORD_BYTES = 72;

const HOUR = 60 * 60 * 1000;
// Separate keys from the sign-in limits, so signing up never locks anybody's sign-in.
export const SIGN_UP_IP_POLICY: ThrottlePolicy = { limit: 5, windowMs: HOUR, lockMs: HOUR };
export const SIGN_UP_ACCOUNT_POLICY: ThrottlePolicy = { limit: 3, windowMs: HOUR, lockMs: HOUR };
// Every visitor without a known address shares one counter. It cannot be as strict as a real
// address (five sign-ups would close the door to everybody), nor absent (accounts could be created
// without bound), so it is a much higher ceiling for all of them together.
export const SIGN_UP_UNKNOWN_ADDRESS_POLICY: ThrottlePolicy = { limit: 100, windowMs: HOUR, lockMs: HOUR };

const signUpSchema = z.object({
  name: z.string().trim().min(1, "Informe seu nome.").max(100, "O nome pode ter até 100 caracteres."),
  email: emailSchema,
  password: z
    .string()
    .min(MIN_PASSWORD_LENGTH, `A senha precisa ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`)
    .refine((value) => Buffer.byteLength(value, "utf8") <= MAX_PASSWORD_BYTES, `A senha pode ter até ${MAX_PASSWORD_BYTES} caracteres.`),
});

// The one answer to every well-formed request: a new account, an e-mail that already had one and a
// request refused by the limit all read the same.
export const SIGN_UP_ACCEPTED_MESSAGE =
  "Pedido recebido. Se este e-mail ainda não tinha conta, ela foi criada: entre com seu e-mail e senha. Se já tinha, nada mudou.";

export type SignUpOutcome = { status: "accepted" } | { status: "invalid"; message: string };

function invalid(error: z.ZodError): SignUpOutcome {
  const issue = error.issues[0];
  return { status: "invalid", message: issue?.path[0] === "email" ? "E-mail inválido." : (issue?.message ?? "Dados inválidos.") };
}

// Both counters always count, so an attempt costs the same whichever one refuses it.
async function admitted(db: PrismaClient, ip: string, email: string, now: Date): Promise<boolean> {
  const unknown = ip === UNKNOWN_CLIENT;
  if (unknown) warnUnknownAddress(logger);
  const byAddress = await registerAttempt(db, `signup-ip:${ip}`, unknown ? SIGN_UP_UNKNOWN_ADDRESS_POLICY : SIGN_UP_IP_POLICY, now);
  const byAccount = await registerAttempt(db, `signup-account:${email}`, SIGN_UP_ACCOUNT_POLICY, now);
  return byAddress.allowed && byAccount.allowed;
}

/**
 * Public sign-up. A well-formed request always gets "accepted" after the same work (two counters,
 * one bcrypt hash): the response and its timing do not say whether the e-mail already had an
 * account or whether the limit refused the request. The account is created by a single
 * insert-or-nothing statement, so an existing account is never touched.
 *
 * Without e-mail verification one thing stays observable from outside: after signing up, trying to
 * sign in with the chosen password tells whether the account is the caller's.
 */
export async function signUp(db: PrismaClient, input: unknown, ip: string, now: Date): Promise<SignUpOutcome> {
  const parsed = signUpSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);

  const { name, email, password } = parsed.data;
  const allowed = await admitted(db, ip, email, now);
  const hash = await bcrypt.hash(password, PASSWORD_HASH_COST);
  if (allowed) await db.user.createMany({ data: [{ name, email, password: hash }], skipDuplicates: true });

  logger.info("Sign-up request handled");
  return { status: "accepted" };
}
