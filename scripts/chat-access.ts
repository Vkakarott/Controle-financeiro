import "dotenv/config";
import { prisma } from "@/lib/prisma";
import { listChatAccounts, setChatEnabled, type ChatAccount } from "@/server/auth/chat-access";

const USAGE = "Uso: npm run chat:enable -- <e-mail> | npm run chat:disable -- <e-mail> | npm run chat:list\n";

const describe = (account: ChatAccount): string => `${account.email}  (${account.name}, conta criada em ${account.createdAt.toISOString().slice(0, 10)}, id ${account.id})`;

async function set(email: string, enabled: boolean): Promise<void> {
  const result = await setChatEnabled(prisma, email, enabled);
  if (!result.ok) throw new Error(result.error.message);
  process.stdout.write(`Chat ${enabled ? "liberado" : "bloqueado"} para ${describe(result.value)}\n`);
  if (enabled) process.stdout.write("Confira que esta conta é de quem você pensa: e-mails não são verificados no cadastro.\n");
}

async function list(): Promise<void> {
  const accounts = await listChatAccounts(prisma);
  process.stdout.write(accounts.length === 0 ? "Nenhuma conta com o chat liberado.\n" : `${accounts.map(describe).join("\n")}\n`);
}

async function main(): Promise<void> {
  const [command, email] = process.argv.slice(2);
  if (command === "enable" && email) return set(email, true);
  if (command === "disable" && email) return set(email, false);
  if (command === "list") return list();
  process.stderr.write(USAGE);
  process.exitCode = 1;
}

main()
  .catch((error: unknown) => {
    process.stderr.write(`Falhou: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
