import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestPrisma, resetDatabase } from "@/server/testing/db";
import { isOwnerSession } from "./owner-session";
import { seedOwner } from "./seed-owner";

const prisma = createTestPrisma();

beforeEach(async () => {
  await resetDatabase(prisma);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("isOwnerSession", () => {
  it("accepts only a session that points to the existing owner", async () => {
    await seedOwner(prisma, { name: "Dono", email: "dono@teste.local", password: "senha-longa-123" });
    const owner = await prisma.user.findFirstOrThrow();

    expect(await isOwnerSession(prisma, { user: { id: owner.id } })).toBe(true);
    expect(await isOwnerSession(prisma, { user: { id: "someone-else" } })).toBe(false);
    expect(await isOwnerSession(prisma, { user: {} })).toBe(false);
    expect(await isOwnerSession(prisma, null)).toBe(false);
  });

  it("refuses a session whose user no longer exists", async () => {
    await seedOwner(prisma, { name: "Dono", email: "dono@teste.local", password: "senha-longa-123" });
    const owner = await prisma.user.findFirstOrThrow();
    await prisma.user.delete({ where: { id: owner.id } });
    expect(await isOwnerSession(prisma, { user: { id: owner.id } })).toBe(false);
  });
});

describe("single owner", () => {
  it("lets the database hold only one user, so a second account can never pass as the owner", async () => {
    await seedOwner(prisma, { name: "Dono", email: "dono@teste.local", password: "senha-longa-123" });
    const owner = await prisma.user.findFirstOrThrow();

    await expect(prisma.user.create({ data: { name: "Outro", email: "outro@teste.local", password: "x" } })).rejects.toThrow();
    expect(await prisma.user.count()).toBe(1);
    expect(await isOwnerSession(prisma, { user: { id: owner.id } })).toBe(true);
    expect(await seedOwner(prisma, { name: "Outro", email: "outro@teste.local", password: "outra-senha-123" })).toEqual({ created: false });
  });
});
