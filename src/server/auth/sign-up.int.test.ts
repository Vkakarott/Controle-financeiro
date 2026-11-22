import bcrypt from "bcryptjs";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { logger } from "@/server/logger";
import { loadPanel } from "@/server/panel";
import { createCategory } from "@/server/services/categories";
import { createTestPrisma, resetDatabase, testUserDb } from "@/server/testing/db";
import { authorizeSignIn } from "./authorize-sign-in";
import { UNKNOWN_CLIENT, resetUnknownAddressWarning } from "./client-ip";
import { SIGN_UP_ACCOUNT_POLICY, SIGN_UP_IP_POLICY, signUp } from "./sign-up";

const prisma = createTestPrisma();
const NOW = new Date("2026-11-22T12:00:00.000Z");
const ANA = { name: " Ana ", email: " Ana@Example.com ", password: "correct-horse-battery" };
const ACCEPTED = { status: "accepted" };
// Twelve-round hashes take about a quarter of a second each.
const SLOW = 30_000;

beforeEach(async () => {
  await resetDatabase(prisma);
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("signUp", () => {
  it("creates the account with a trimmed name, a normalized e-mail and a hashed password", async () => {
    expect(await signUp(prisma, ANA, "1.1.1.1", NOW)).toEqual(ACCEPTED);

    const user = await prisma.user.findFirstOrThrow();
    expect(user).toMatchObject({ name: "Ana", email: "ana@example.com" });
    expect(user.password).not.toContain(ANA.password);
    expect(bcrypt.getRounds(user.password)).toBe(12);
    expect(await bcrypt.compare(ANA.password, user.password)).toBe(true);
  });

  it("lets the new account sign in, with the same hash the sign-in checks", async () => {
    await signUp(prisma, ANA, "1.1.1.1", NOW);

    expect(await authorizeSignIn(prisma, { email: "ana@example.com", password: ANA.password }, "1.1.1.1", NOW)).toMatchObject({ status: "ok", user: { email: "ana@example.com" } });
    expect(await authorizeSignIn(prisma, { email: "ana@example.com", password: "wrong-password-123" }, "1.1.1.1", NOW)).toEqual({ status: "invalid" });
  });

  it("answers an e-mail that already has an account exactly like a new one, and leaves that account alone", async () => {
    const hash = vi.spyOn(bcrypt, "hash");
    const first = await signUp(prisma, ANA, "1.1.1.1", NOW);
    const before = await prisma.user.findFirstOrThrow();

    const again = await signUp(prisma, { name: "Impostora", email: "ANA@example.com", password: "another-long-password" }, "2.2.2.2", NOW);

    expect(again).toEqual(first);
    expect(hash).toHaveBeenCalledTimes(2);
    expect(await prisma.user.findMany()).toEqual([before]);
    expect(await bcrypt.compare(ANA.password, before.password)).toBe(true);
  });

  it("explains malformed input without creating anything or spending a hash", async () => {
    const hash = vi.spyOn(bcrypt, "hash");
    const message = async (input: unknown): Promise<string> => {
      const outcome = await signUp(prisma, input, "1.1.1.1", NOW);
      return outcome.status === "invalid" ? outcome.message : "accepted";
    };

    expect(await message({ ...ANA, name: "  " })).toBe("Informe seu nome.");
    expect(await message({ ...ANA, email: "not-an-email" })).toBe("E-mail inválido.");
    expect(await message({ ...ANA, password: "short" })).toBe("A senha precisa ter pelo menos 12 caracteres.");
    expect(await message({ ...ANA, password: "ã".repeat(37) })).toBe("A senha pode ter até 72 caracteres.");
    expect(await message(undefined)).not.toBe("accepted");
    expect(hash).not.toHaveBeenCalled();
    expect(await prisma.user.count()).toBe(0);
    expect(await prisma.loginThrottle.count()).toBe(0);
  });

  it("accepts a password of exactly 72 bytes", async () => {
    expect(await signUp(prisma, { ...ANA, password: "a".repeat(72) }, "1.1.1.1", NOW)).toEqual(ACCEPTED);
    expect(await prisma.user.count()).toBe(1);
  });

  it("stops creating accounts from one address after its limit, answering the same and still hashing", async () => {
    const hash = vi.spyOn(bcrypt, "hash");
    for (let i = 0; i < SIGN_UP_IP_POLICY.limit; i++) await signUp(prisma, { ...ANA, email: `user${i}@example.com` }, "6.6.6.6", NOW);

    expect(await signUp(prisma, { ...ANA, email: "late@example.com" }, "6.6.6.6", NOW)).toEqual(ACCEPTED);
    expect(hash).toHaveBeenCalledTimes(SIGN_UP_IP_POLICY.limit + 1);
    expect(await prisma.user.count()).toBe(SIGN_UP_IP_POLICY.limit);
    expect(await prisma.user.count({ where: { email: "late@example.com" } })).toBe(0);

    expect(await signUp(prisma, { ...ANA, email: "elsewhere@example.com" }, "7.7.7.7", NOW)).toEqual(ACCEPTED);
    expect(await prisma.user.count({ where: { email: "elsewhere@example.com" } })).toBe(1);
  }, SLOW);

  describe("with an unknown address (no trusted proxy)", () => {
    beforeEach(() => resetUnknownAddressWarning());

    it("cannot be closed to everybody: no number of requests from unknown addresses stops a new e-mail from signing up", async () => {
      await prisma.loginThrottle.create({ data: { key: "signup-ip:unknown", attempts: 10_000, windowStart: NOW, lockedUntil: new Date(NOW.getTime() + 3_600_000) } });
      for (let i = 0; i <= SIGN_UP_IP_POLICY.limit; i++) await signUp(prisma, { ...ANA, email: `user${i}@example.com` }, UNKNOWN_CLIENT, NOW);

      expect(await prisma.user.count()).toBe(SIGN_UP_IP_POLICY.limit + 1);
      // Nothing is counted under the shared key.
      expect((await prisma.loginThrottle.findUniqueOrThrow({ where: { key: "signup-ip:unknown" } })).attempts).toBe(10_000);
    }, SLOW);

    it("still limits the attempts for one e-mail", async () => {
      for (let i = 0; i <= SIGN_UP_ACCOUNT_POLICY.limit; i++) await signUp(prisma, ANA, UNKNOWN_CLIENT, NOW);
      const row = await prisma.loginThrottle.findUniqueOrThrow({ where: { key: "signup-account:ana@example.com" } });
      expect(row.lockedUntil).not.toBeNull();
      expect(await prisma.user.count()).toBe(1);
    }, SLOW);

    it("says so in the log once", async () => {
      const warn = vi.spyOn(logger, "warn").mockImplementation(() => undefined);
      await signUp(prisma, ANA, UNKNOWN_CLIENT, NOW);
      await signUp(prisma, { ...ANA, email: "bia@example.com" }, UNKNOWN_CLIENT, NOW);
      expect(warn.mock.calls).toEqual([["Client address unknown: per-address limits are relaxed. Behind a proxy, set TRUSTED_PROXY_HOPS."]]);
    });
  });

  it("limits the attempts for one e-mail across addresses", async () => {
    await prisma.user.create({ data: { name: "Ana", email: "ana@example.com", password: "existing-hash" } });
    for (let i = 0; i <= SIGN_UP_ACCOUNT_POLICY.limit; i++) expect(await signUp(prisma, ANA, `10.0.0.${i}`, NOW)).toEqual(ACCEPTED);

    const row = await prisma.loginThrottle.findUniqueOrThrow({ where: { key: "signup-account:ana@example.com" } });
    expect(row.lockedUntil).not.toBeNull();
    expect((await prisma.user.findFirstOrThrow()).password).toBe("existing-hash");
  }, SLOW);

  it("lets the e-mail sign up again once its lock has expired", async () => {
    const later = new Date(NOW.getTime() + SIGN_UP_ACCOUNT_POLICY.lockMs + 1000);
    await prisma.loginThrottle.create({ data: { key: "signup-account:ana@example.com", attempts: 9, windowStart: NOW, lockedUntil: new Date(NOW.getTime() + SIGN_UP_ACCOUNT_POLICY.lockMs) } });

    await signUp(prisma, ANA, "1.1.1.1", NOW);
    expect(await prisma.user.count()).toBe(0);
    await signUp(prisma, ANA, "1.1.1.1", later);
    expect(await prisma.user.count()).toBe(1);
  });

  it("keeps its counters apart from the sign-in ones", async () => {
    await signUp(prisma, ANA, "1.1.1.1", NOW);
    const keys = (await prisma.loginThrottle.findMany({ orderBy: { key: "asc" } })).map((row) => row.key);
    expect(keys).toEqual(["signup-account:ana@example.com", "signup-ip:1.1.1.1"]);
  });

  it("logs one line that says nothing about the request", async () => {
    const info = vi.spyOn(logger, "info").mockImplementation(() => undefined);
    await signUp(prisma, ANA, "1.1.1.1", NOW);
    await signUp(prisma, ANA, "1.1.1.1", NOW);
    expect(info.mock.calls).toEqual([["Sign-up request handled"], ["Sign-up request handled"]]);
  });

  it("starts the new account with no data, apart from everyone else's", async () => {
    await signUp(prisma, ANA, "1.1.1.1", NOW);
    await signUp(prisma, { name: "Bia", email: "bia@example.com", password: "another-long-password" }, "2.2.2.2", NOW);
    const [ana, bia] = await prisma.user.findMany({ orderBy: { email: "asc" } });
    await createCategory(testUserDb(prisma, ana.id), "k1", { name: "Mercado" });

    const panel = await loadPanel(testUserDb(prisma, bia.id), "2026-11-22");
    expect(panel.dashboard.openingBalanceRequired).toBe(true);
    expect(await testUserDb(prisma, bia.id).category.count()).toBe(0);
    expect(await testUserDb(prisma, ana.id).category.count()).toBe(1);
  });
});
