import "dotenv/config";
import { prisma } from "@/lib/prisma";
import { createAccessToken, listAccessTokens, revokeAccessToken } from "@/server/auth/access-tokens";

const USAGE = 'Uso: npm run token -- create "<nome>" | list | revoke <id>\n';

async function create(name: string): Promise<void> {
  const created = await createAccessToken(prisma, name);
  if (!created.ok) throw new Error(created.error.message);
  process.stdout.write(`Token criado (id ${created.value.id}). Guarde agora; ele não será mostrado de novo:\n${created.value.token}\n`);
}

async function list(): Promise<void> {
  for (const t of await listAccessTokens(prisma)) {
    const state = t.revokedAt ? "revogado" : `último uso: ${t.lastUsedAt?.toISOString() ?? "nunca"}`;
    process.stdout.write(`${t.id}  ${t.prefix}…  ${t.name}  (${state})\n`);
  }
}

async function revoke(id: string): Promise<void> {
  const revoked = await revokeAccessToken(prisma, id);
  if (!revoked.ok) throw new Error(revoked.error.message);
  process.stdout.write("Token revogado.\n");
}

async function main(): Promise<void> {
  const [command, arg] = process.argv.slice(2);
  if (command === "create" && arg) return create(arg);
  if (command === "list") return list();
  if (command === "revoke" && arg) return revoke(arg);
  process.stderr.write(USAGE);
  process.exitCode = 1;
}

main()
  .catch((error: unknown) => {
    process.stderr.write(`Falhou: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
