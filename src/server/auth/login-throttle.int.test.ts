import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestPrisma, resetDatabase } from "@/server/testing/db";
import { clearAttempts, pruneStaleAttempts, registerAttempt, type ThrottlePolicy } from "./login-throttle";

const prisma = createTestPrisma();
const POLICY: ThrottlePolicy = { limit: 3, windowMs: 60_000, lockMs: 300_000 };
const T0 = new Date("2026-11-16T12:00:00.000Z");
const at = (ms: number): Date => new Date(T0.getTime() + ms);

async function attempts(key: string, count: number, now: Date): Promise<boolean[]> {
  const verdicts: boolean[] = [];
  for (let i = 0; i < count; i++) verdicts.push((await registerAttempt(prisma, key, POLICY, now)).allowed);
  return verdicts;
}

beforeEach(async () => {
  await resetDatabase(prisma);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("registerAttempt", () => {
  it("allows `limit` attempts in a window and locks on the next one", async () => {
    expect(await attempts("k", 4, T0)).toEqual([true, true, true, false]);
    const verdict = await registerAttempt(prisma, "k", POLICY, at(1000));
    expect(verdict).toEqual({ allowed: false, lockedUntil: at(300_000) });
  });

  it("keeps the lock until it expires without extending it, then counts afresh", async () => {
    await attempts("k", 4, T0);
    expect((await registerAttempt(prisma, "k", POLICY, at(299_999))).lockedUntil).toEqual(at(300_000));
    expect(await attempts("k", 4, at(300_000))).toEqual([true, true, true, false]);
  });

  it("starts a new window once the old one ends", async () => {
    await attempts("k", 3, T0);
    expect(await attempts("k", 3, at(60_000))).toEqual([true, true, true]);
  });

  it("counts each key on its own", async () => {
    await attempts("a", 4, T0);
    expect(await attempts("b", 1, T0)).toEqual([true]);
  });

  it("does not let parallel attempts get past the limit", async () => {
    const verdicts = await Promise.all(
      Array.from({ length: 10 }, () => registerAttempt(prisma, "k", POLICY, T0)),
    );
    expect(verdicts.filter((v) => v.allowed)).toHaveLength(3);
  });
});

describe("clearAttempts and pruneStaleAttempts", () => {
  it("clears only the given keys", async () => {
    await attempts("a", 4, T0);
    await attempts("b", 4, T0);
    await clearAttempts(prisma, ["a"]);
    expect(await attempts("a", 1, T0)).toEqual([true]);
    expect(await attempts("b", 1, T0)).toEqual([false]);
  });

  it("deletes rows idle for a day, but never a running lock", async () => {
    const day = 24 * 60 * 60_000;
    await attempts("idle", 1, T0);
    await prisma.loginThrottle.create({
      data: { key: "locked", attempts: 4, windowStart: T0, lockedUntil: at(2 * day) },
    });
    await pruneStaleAttempts(prisma, at(day + 1));
    expect((await prisma.loginThrottle.findMany()).map((row) => row.key)).toEqual(["locked"]);
  });
});
