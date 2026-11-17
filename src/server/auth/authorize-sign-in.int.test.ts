import bcrypt from "bcryptjs";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestPrisma, resetDatabase } from "@/server/testing/db";
import { authorizeSignIn } from "./authorize-sign-in";
import { ACCOUNT_POLICY, IP_POLICY } from "./login-throttle";

const prisma = createTestPrisma();
const NOW = new Date("2026-11-16T12:00:00.000Z");
const GOOD = { email: "owner@example.com", password: "correct-horse-battery" };
const BAD = { email: "owner@example.com", password: "wrong" };
// Unknown e-mails are compared against a cost-12 hash (~250 ms each), so twenty of them take a while.
const SLOW = 30_000;

async function fail(times: number, credentials: unknown, ip: string): Promise<void> {
  for (let i = 0; i < times; i++) await authorizeSignIn(prisma, credentials, ip, NOW);
}

beforeEach(async () => {
  await resetDatabase(prisma);
  await prisma.user.create({
    data: { name: "Owner", email: GOOD.email, password: await bcrypt.hash(GOOD.password, 4) },
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("authorizeSignIn", () => {
  it("signs in with the right password and reports a wrong one as invalid", async () => {
    expect(await authorizeSignIn(prisma, GOOD, "1.1.1.1", NOW)).toMatchObject({ status: "ok", user: { email: GOOD.email } });
    expect(await authorizeSignIn(prisma, BAD, "1.1.1.1", NOW)).toEqual({ status: "invalid" });
  });

  it("locks the account after its limit, even for the right password and from other addresses", async () => {
    for (let i = 0; i < ACCOUNT_POLICY.limit; i++) await fail(1, BAD, `10.0.0.${i}`);
    expect(await authorizeSignIn(prisma, GOOD, "10.0.1.1", NOW)).toEqual({ status: "throttled" });
  });

  it("matches the account regardless of e-mail case and spaces", async () => {
    await fail(ACCOUNT_POLICY.limit, { ...BAD, email: " OWNER@example.com" }, "10.0.0.1");
    expect(await authorizeSignIn(prisma, GOOD, "10.0.0.2", NOW)).toEqual({ status: "throttled" });
  });

  it("locks an address after its limit, whatever the e-mails tried", async () => {
    for (let i = 0; i < IP_POLICY.limit; i++) await fail(1, { email: `x${i}@example.com`, password: "p" }, "6.6.6.6");
    expect(await authorizeSignIn(prisma, GOOD, "6.6.6.6", NOW)).toEqual({ status: "throttled" });
    expect(await authorizeSignIn(prisma, GOOD, "7.7.7.7", NOW)).toMatchObject({ status: "ok" });
  }, SLOW);

  it("counts malformed input against the address", async () => {
    await fail(IP_POLICY.limit, { email: "not-an-email" }, "6.6.6.6");
    expect(await authorizeSignIn(prisma, GOOD, "6.6.6.6", NOW)).toEqual({ status: "throttled" });
  });

  it("does not count attempts from a locked address against the account", async () => {
    await fail(IP_POLICY.limit, { email: "x@example.com", password: "p" }, "6.6.6.6");
    await fail(ACCOUNT_POLICY.limit, BAD, "6.6.6.6");
    expect(await authorizeSignIn(prisma, GOOD, "7.7.7.7", NOW)).toMatchObject({ status: "ok" });
  }, SLOW);

  it("clears the counters after a successful sign-in", async () => {
    await fail(ACCOUNT_POLICY.limit - 1, BAD, "1.1.1.1");
    await authorizeSignIn(prisma, GOOD, "1.1.1.1", NOW);
    await fail(ACCOUNT_POLICY.limit - 1, BAD, "1.1.1.1");
    expect(await authorizeSignIn(prisma, GOOD, "1.1.1.1", NOW)).toMatchObject({ status: "ok" });
  });
});
