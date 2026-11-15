import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { assertTestDatabaseUrl, createTestPrisma, resetDatabase } from "./db";

const prisma = createTestPrisma();

beforeEach(async () => {
  await resetDatabase(prisma);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("test database helper", () => {
  it("writes and reads a user", async () => {
    await prisma.user.create({ data: { name: "Owner", email: "owner@example.com", password: "hash" } });
    const found = await prisma.user.findUnique({ where: { email: "owner@example.com" } });
    expect(found?.name).toBe("Owner");
  });

  it("starts every test from an empty database", async () => {
    expect(await prisma.user.count()).toBe(0);
  });

  it("refuses a database whose name does not end with _test", () => {
    expect(() => assertTestDatabaseUrl("postgresql://u:p@localhost:5432/finance")).toThrow(/_test/);
    expect(() => assertTestDatabaseUrl(undefined)).toThrow(/DATABASE_URL_TEST/);
  });
});
