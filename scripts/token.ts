import "dotenv/config";
import { prisma } from "@/lib/prisma";
import { createAccessToken, listAccessTokens, revokeAccessToken } from "@/server/auth/access-tokens";

const USAGE = 'Uso: npm run token -- create <e-mail> "<nome>" | list <e-mail> | revoke <e-mail> <id>\n';

async function userIdOf(email: string): Promise<string> {
  const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() }, select: { id: true } });
  if (!user) throw new Error(`Nenhum usuário com o e-mail ${email}.`);
  return user.id;
}

async function create(email: string, name: string): Promise<void> {
  const created = await createAccessToken(prisma, await userIdOf(email), name);
  if (!created.ok) throw new Error(created.error.message);
  process.stdout.write(`Token criado (id ${created.value.id}). Guarde agora; ele não será mostrado de novo:\n${created.value.token}\n`);
}

async function list(email: string): Promise<void> {
  for (const t of await listAccessTokens(prisma, await userIdOf(email))) {
    const state = t.revokedAt ? "revogado" : `último uso: ${t.lastUsedAt?.toISOString() ?? "nunca"}`;
    process.stdout.write(`${t.id}  ${t.prefix}…  ${t.name}  (${state})\n`);
  }
}

async function revoke(email: string, id: string): Promise<void> {
  const revoked = await revokeAccessToken(prisma, await userIdOf(email), id);
  if (!revoked.ok) throw new Error(revoked.error.message);
  process.stdout.write("Token revogado.\n");
}

async function main(): Promise<void> {
  const [command, email, arg] = process.argv.slice(2);
  if (command === "create" && email && arg) return create(email, arg);
  if (command === "list" && email) return list(email);
  if (command === "revoke" && email && arg) return revoke(email, arg);
  process.stderr.write(USAGE);
  process.exitCode = 1;
}

main()
  .catch((error: unknown) => {
    process.stderr.write(`Falhou: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
