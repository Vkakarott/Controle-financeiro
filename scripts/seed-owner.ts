import "dotenv/config";
import { prisma } from "@/lib/prisma";
import { seedOwner } from "@/server/auth/seed-owner";

async function main(): Promise<void> {
  const { created } = await seedOwner(prisma, {
    name: process.env.OWNER_NAME ?? "",
    email: process.env.OWNER_EMAIL ?? "",
    password: process.env.OWNER_PASSWORD ?? "",
  });
  process.stdout.write(created ? "Account created.\n" : "This e-mail already has an account; nothing to do.\n");
}

main()
  .catch((error: unknown) => {
    process.stderr.write(`Seed failed: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
