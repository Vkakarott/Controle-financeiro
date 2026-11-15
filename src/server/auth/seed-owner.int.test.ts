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

  it("does not create a second owner when run again", async () => {
    await seedOwner(prisma, owner);
    expect(await seedOwner(prisma, { ...owner, email: "another@example.com" })).toEqual({ created: false });
    expect(await prisma.user.count()).toBe(1);
  });

  it("rejects a short password and an invalid e-mail", async () => {
    await expect(seedOwner(prisma, { ...owner, password: "short" })).rejects.toThrow(/12 characters/);
    await expect(seedOwner(prisma, { ...owner, email: "nope" })).rejects.toThrow();
    expect(await prisma.user.count()).toBe(0);
  });
});
