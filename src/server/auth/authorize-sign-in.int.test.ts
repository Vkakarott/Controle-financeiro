import bcrypt from "bcryptjs";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestPrisma, resetDatabase } from "@/server/testing/db";
import { logger } from "@/server/logger";
import { authorizeSignIn, clientVisibleUser } from "./authorize-sign-in";
import { UNKNOWN_CLIENT, resetUnknownAddressWarning } from "./client-ip";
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

afterEach(() => {
  vi.restoreAllMocks();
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

  it("answers a locked account, a locked address and a wrong password identically", async () => {
    const wrongPassword = clientVisibleUser(await authorizeSignIn(prisma, BAD, "1.1.1.1", NOW));

    await fail(ACCOUNT_POLICY.limit, BAD, "2.2.2.2");
    const lockedAccount = await authorizeSignIn(prisma, GOOD, "3.3.3.3", NOW);
    await fail(IP_POLICY.limit, { email: "not-an-email" }, "6.6.6.6");
    const lockedAddress = await authorizeSignIn(prisma, { email: "x@example.com", password: "p" }, "6.6.6.6", NOW);

    expect(lockedAccount.status).toBe("throttled");
    expect(lockedAddress.status).toBe("throttled");
    expect(wrongPassword).toBeNull();
    expect(clientVisibleUser(lockedAccount)).toBe(wrongPassword);
    expect(clientVisibleUser(lockedAddress)).toBe(wrongPassword);
  });

  it("compares the password on a locked account and on a locked address, like a wrong password does", async () => {
    await fail(ACCOUNT_POLICY.limit, BAD, "2.2.2.2");
    await fail(IP_POLICY.limit, { email: "not-an-email" }, "6.6.6.6");
    const compare = vi.spyOn(bcrypt, "compare");

    const wrongPassword = await authorizeSignIn(prisma, { email: "other@example.com", password: "p" }, "1.1.1.1", NOW);
    const lockedAccount = await authorizeSignIn(prisma, GOOD, "3.3.3.3", NOW);
    const lockedAddress = await authorizeSignIn(prisma, { email: "x@example.com", password: "p" }, "6.6.6.6", NOW);

    expect([wrongPassword.status, lockedAccount.status, lockedAddress.status]).toEqual(["invalid", "throttled", "throttled"]);
    expect(compare).toHaveBeenCalledTimes(3);
    expect(compare.mock.calls.map(([password]) => password)).toEqual(["p", GOOD.password, "p"]);
    expect(clientVisibleUser(lockedAccount)).toBe(clientVisibleUser(wrongPassword));
    expect(clientVisibleUser(lockedAddress)).toBe(clientVisibleUser(wrongPassword));
  });

  it("logs a wrong password, malformed input and both locks with the same line and no fields", async () => {
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => undefined);

    await fail(ACCOUNT_POLICY.limit + 1, BAD, "2.2.2.2");
    await fail(IP_POLICY.limit + 1, { email: "not-an-email" }, "6.6.6.6");

    expect(warn).toHaveBeenCalledTimes(ACCOUNT_POLICY.limit + 1 + IP_POLICY.limit + 1);
    for (const call of warn.mock.calls) expect(call).toEqual(["Sign-in refused"]);
  });

  it("logs nothing for a successful sign-in", async () => {
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => undefined);
    await authorizeSignIn(prisma, GOOD, "1.1.1.1", NOW);
    expect(warn).not.toHaveBeenCalled();
  });

  describe("with an unknown address (no trusted proxy)", () => {
    beforeEach(() => resetUnknownAddressWarning());

    it("never locks everybody out: any number of failures from unknown addresses leaves other accounts free to sign in", async () => {
      await fail(IP_POLICY.limit + 5, { email: "not-an-email" }, UNKNOWN_CLIENT);
      for (let i = 0; i < 3; i++) await fail(1, { email: `x${i}@example.com`, password: "p" }, UNKNOWN_CLIENT);

      expect(await authorizeSignIn(prisma, GOOD, UNKNOWN_CLIENT, NOW)).toMatchObject({ status: "ok" });
      expect(await prisma.loginThrottle.count({ where: { key: { startsWith: "ip:" } } })).toBe(0);
    });

    it("still locks the account that is being guessed", async () => {
      await fail(ACCOUNT_POLICY.limit, BAD, UNKNOWN_CLIENT);
      expect(await authorizeSignIn(prisma, GOOD, UNKNOWN_CLIENT, NOW)).toEqual({ status: "throttled" });
    });

    it("clears the account counter after a successful sign-in", async () => {
      await fail(ACCOUNT_POLICY.limit - 1, BAD, UNKNOWN_CLIENT);
      await authorizeSignIn(prisma, GOOD, UNKNOWN_CLIENT, NOW);
      expect(await prisma.loginThrottle.count()).toBe(0);
    });

    it("says so in the log once, with nothing about the request", async () => {
      const warn = vi.spyOn(logger, "warn").mockImplementation(() => undefined);
      await authorizeSignIn(prisma, GOOD, UNKNOWN_CLIENT, NOW);
      await authorizeSignIn(prisma, GOOD, UNKNOWN_CLIENT, NOW);
      await authorizeSignIn(prisma, GOOD, "1.1.1.1", NOW);

      expect(warn.mock.calls).toEqual([["Client address unknown: per-address limits are relaxed. Behind a proxy, set TRUSTED_PROXY_HOPS."]]);
    });
  });
});
