import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { forUser, type UserDb } from "@/server/db/user-db";

const MIGRATIONS_TABLE = "_prisma_migrations";

export function assertTestDatabaseUrl(url: string | undefined): string {
  if (!url) throw new Error("DATABASE_URL_TEST is required to run integration tests.");
  const databaseName = new URL(url).pathname.replace("/", "");
  if (!databaseName.endsWith("_test")) {
    throw new Error(`Refusing to use "${databaseName}" as a test database: its name must end with "_test".`);
  }
  return url;
}

export function createTestPrisma(): PrismaClient {
  const connectionString = assertTestDatabaseUrl(process.env.DATABASE_URL_TEST);
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}

export async function resetDatabase(prisma: PrismaClient): Promise<void> {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> ${MIGRATIONS_TABLE}`;
  if (tables.length === 0) return;

  const names = tables.map(({ tablename }) => `"${tablename}"`).join(", ");
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${names} RESTART IDENTITY CASCADE`);
}

// The user most integration tests act as. Tests about isolation create a second one.
export const TEST_USER_ID = "test-user";

export async function createTestUser(prisma: PrismaClient, id: string): Promise<void> {
  await prisma.user.create({ data: { id, name: id, email: `${id}@example.com`, password: "not-a-real-hash" } });
}

/** Empties the database and leaves only the default test user in it. */
export async function resetWithUser(prisma: PrismaClient): Promise<void> {
  await resetDatabase(prisma);
  await createTestUser(prisma, TEST_USER_ID);
}

/** The database as the default test user sees it. */
export function testUserDb(prisma: PrismaClient, userId: string = TEST_USER_ID): UserDb {
  return forUser(prisma, userId);
}
