import { fail, ok, type Result } from "@/domain/result";
import type { PrismaClient } from "@/generated/prisma/client";
import { emailSchema } from "./verify-credentials";

export interface ChatAccount {
  id: string;
  name: string;
  email: string;
  createdAt: Date;
  chatEnabled: boolean;
}

const SELECT = { id: true, name: true, email: true, createdAt: true, chatEnabled: true } as const;

/**
 * Turns the chat on or off for one account. This is the only way the flag changes, and it is only
 * reachable from the command line (scripts/chat-access.ts): e-mails are not verified, so nothing a
 * visitor types may decide who uses a paid feature. The account must already exist.
 */
export async function setChatEnabled(db: PrismaClient, email: string, enabled: boolean): Promise<Result<ChatAccount>> {
  const parsed = emailSchema.safeParse(email);
  if (!parsed.success) return fail("invalid_email", "E-mail inválido.");
  const user = await db.user.findUnique({ where: { email: parsed.data }, select: { id: true } });
  if (!user) return fail("user_not_found", "Nenhuma conta com esse e-mail. A conta precisa existir antes (crie em /signup).");
  return ok(await db.user.update({ where: { id: user.id }, data: { chatEnabled: enabled }, select: SELECT }));
}

/** The accounts that may use the chat. */
export function listChatAccounts(db: PrismaClient): Promise<ChatAccount[]> {
  return db.user.findMany({ where: { chatEnabled: true }, orderBy: { email: "asc" }, select: SELECT });
}
