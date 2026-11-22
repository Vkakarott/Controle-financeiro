import { createHash, randomBytes } from "node:crypto";
import { fail, ok, type Result } from "@/domain/result";
import type { PrismaClient } from "@/generated/prisma/client";

const TOKEN_PREFIX = "cfp_"; // "controle financeiro personal"
const SECRET_BYTES = 32;
const VISIBLE_PREFIX_LENGTH = TOKEN_PREFIX.length + 6;

export interface AccessTokenItem {
  id: string;
  name: string;
  prefix: string;
  createdAt: Date;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
}

export const hashToken = (token: string): string => createHash("sha256").update(token).digest("hex");

// A token acts as the user it was created for. The secret is returned only here; the database
// keeps its hash.
export async function createAccessToken(db: PrismaClient, userId: string, name: string): Promise<Result<{ id: string; token: string }>> {
  const trimmed = name.trim();
  if (trimmed === "") return fail("name_required", "Informe um nome para o token.");
  const token = `${TOKEN_PREFIX}${randomBytes(SECRET_BYTES).toString("base64url")}`;
  const row = await db.accessToken.create({
    data: { userId, name: trimmed, tokenHash: hashToken(token), prefix: token.slice(0, VISIBLE_PREFIX_LENGTH) },
  });
  return ok({ id: row.id, token });
}

// Looks the token up by its hash (no secret ever compared in plain text) and records its use.
// The answer says whose token it is: the caller must confine everything it does to `userId`.
export async function verifyAccessToken(db: PrismaClient, token: string | null): Promise<Result<{ tokenId: string; userId: string }>> {
  if (!token || !token.startsWith(TOKEN_PREFIX)) return fail("invalid_token", "Token inválido.");
  const row = await db.accessToken.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!row || row.revokedAt) return fail("invalid_token", "Token inválido.");
  await db.accessToken.update({ where: { id: row.id }, data: { lastUsedAt: new Date() } });
  return ok({ tokenId: row.id, userId: row.userId });
}

// Only the token's own user can revoke it; someone else's id answers "not found".
export async function revokeAccessToken(db: PrismaClient, userId: string, id: string): Promise<Result<true>> {
  const row = await db.accessToken.findFirst({ where: { id, userId } });
  if (!row) return fail("token_not_found", "Token não encontrado.");
  if (!row.revokedAt) await db.accessToken.update({ where: { id }, data: { revokedAt: new Date() } });
  return ok(true);
}

export async function listAccessTokens(db: PrismaClient, userId: string): Promise<AccessTokenItem[]> {
  return db.accessToken.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, prefix: true, createdAt: true, lastUsedAt: true, revokedAt: true },
  });
}

// "Authorization: Bearer <token>" -> "<token>"; anything else -> null.
export function bearerToken(header: string | null): string | null {
  const match = header?.match(/^Bearer\s+(\S+)$/i);
  return match ? match[1] : null;
}
