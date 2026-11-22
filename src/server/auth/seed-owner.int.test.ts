import bcrypt from "bcryptjs";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestPrisma, resetDatabase } from "@/server/testing/db";
import { seedOwner } from "./seed-owner";

const prisma = createTestPrisma();
const owner = { name: "Owner", email: "Owner@Example.com", password: "a-long-enough-password" };

beforeEach(async () => {
  await resetDatabase(prisma);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("seedOwner", () => {
  it("creates the owner with a hashed password and a normalized e-mail", async () => {
    expect(await seedOwner(prisma, owner)).toEqual({ created: true });
    const user = await prisma.user.findFirstOrThrow();
    expect(user.email).toBe("owner@example.com");
    expect(user.password).not.toBe(owner.password);
    expect(await bcrypt.compare(owner.password, user.password)).toBe(true);
  });

  it("leaves an e-mail that already has an account alone, and creates another account for a new e-mail", async () => {
    await seedOwner(prisma, owner);
    expect(await seedOwner(prisma, { ...owner, email: " OWNER@example.com", password: "another-long-password" })).toEqual({ created: false });
    expect(await prisma.user.count()).toBe(1);
    expect(await bcrypt.compare(owner.password, (await prisma.user.findFirstOrThrow()).password)).toBe(true);

    expect(await seedOwner(prisma, { ...owner, email: "another@example.com" })).toEqual({ created: true });
    expect(await prisma.user.count()).toBe(2);
  });

  it("rejects a short password and an invalid e-mail", async () => {
    await expect(seedOwner(prisma, { ...owner, password: "short" })).rejects.toThrow(/12 characters/);
    await expect(seedOwner(prisma, { ...owner, email: "nope" })).rejects.toThrow();
    expect(await prisma.user.count()).toBe(0);
  });
});
