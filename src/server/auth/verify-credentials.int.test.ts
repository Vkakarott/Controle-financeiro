import bcrypt from "bcryptjs";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestPrisma, resetDatabase } from "@/server/testing/db";
import { verifyCredentials } from "./verify-credentials";

const prisma = createTestPrisma();

beforeEach(async () => {
  await resetDatabase(prisma);
  await prisma.user.create({
    data: { name: "Owner", email: "owner@example.com", password: await bcrypt.hash("correct-horse-battery", 4) },
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("verifyCredentials", () => {
  it("returns the user for a correct password, ignoring e-mail case and spaces", async () => {
    const user = await verifyCredentials(prisma, { email: "  Owner@Example.com ", password: "correct-horse-battery" });
    expect(user).toMatchObject({ name: "Owner", email: "owner@example.com" });
    expect(user).not.toHaveProperty("password");
  });

  it("returns null for a wrong password", async () => {
    expect(await verifyCredentials(prisma, { email: "owner@example.com", password: "wrong" })).toBeNull();
  });

  it("returns null for an unknown e-mail", async () => {
    expect(await verifyCredentials(prisma, { email: "other@example.com", password: "correct-horse-battery" })).toBeNull();
  });

  it("returns null for malformed input", async () => {
    expect(await verifyCredentials(prisma, { email: "not-an-email", password: "x" })).toBeNull();
    expect(await verifyCredentials(prisma, undefined)).toBeNull();
  });
});
