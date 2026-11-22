import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestPrisma, resetDatabase } from "@/server/testing/db";
import { listChatAccounts, setChatEnabled } from "./chat-access";
import { sessionUser } from "./session-user";
import { signUp } from "./sign-up";

const prisma = createTestPrisma();
const NOW = new Date("2026-11-22T12:00:00.000Z");

beforeEach(async () => {
  await resetDatabase(prisma);
  await prisma.user.create({ data: { id: "ana", name: "Ana", email: "ana@example.com", password: "hash" } });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("chat access", () => {
  it("is off for every account until the operator turns it on", async () => {
    expect((await sessionUser(prisma, { user: { id: "ana" } }))?.chatEnabled).toBe(false);
    expect(await listChatAccounts(prisma)).toEqual([]);
  });

  it("is off for an account created by sign-up, whatever the visitor sends", async () => {
    await signUp(prisma, { name: "Bia", email: "bia@example.com", password: "correct-horse-battery", chatEnabled: true }, "1.1.1.1", NOW);
    expect(await prisma.user.findUniqueOrThrow({ where: { email: "bia@example.com" } })).toMatchObject({ chatEnabled: false });
  });

  it("turns on and off for one account by e-mail, ignoring case and spaces", async () => {
    expect(await setChatEnabled(prisma, " ANA@example.com ", true)).toMatchObject({ ok: true, value: { id: "ana", email: "ana@example.com", chatEnabled: true } });
    expect((await sessionUser(prisma, { user: { id: "ana" } }))?.chatEnabled).toBe(true);
    expect((await listChatAccounts(prisma)).map((account) => account.email)).toEqual(["ana@example.com"]);

    expect(await setChatEnabled(prisma, "ana@example.com", false)).toMatchObject({ ok: true, value: { chatEnabled: false } });
    expect(await listChatAccounts(prisma)).toEqual([]);
  });

  it("does not create an account, and does not pre-authorize an e-mail that has none", async () => {
    expect(await setChatEnabled(prisma, "ninguem@example.com", true)).toMatchObject({ ok: false, error: { code: "user_not_found" } });
    expect(await setChatEnabled(prisma, "not-an-email", true)).toMatchObject({ ok: false, error: { code: "invalid_email" } });
    expect(await prisma.user.count()).toBe(1);

    // Whoever signs up with that address afterwards starts without the chat.
    await signUp(prisma, { name: "Alguém", email: "ninguem@example.com", password: "correct-horse-battery" }, "1.1.1.1", NOW);
    expect(await prisma.user.findUniqueOrThrow({ where: { email: "ninguem@example.com" } })).toMatchObject({ chatEnabled: false });
  });
});
