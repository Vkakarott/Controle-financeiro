import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestPrisma, createTestUser, resetWithUser, testUserDb } from "@/server/testing/db";
import { HOLD_TTL_MS, admitMessage, dayOf, hourOf, releaseExpiredHolds, reserveTokens, settleTokens, tokensToday } from "./usage";

const root = createTestPrisma();
const OTHER = "other-user";
const ana = testUserDb(root);
const bia = testUserDb(root, OTHER);
const NOW = new Date("2026-11-22T18:30:00.000Z");
const LIMITS = { messagesPerHour: 3, tokensPerDay: 1000 };
const at = (iso: string): Date => new Date(iso);

// Tokens really spent: reserved and settled for the same amount.
async function spend(db: typeof ana, tokens: number, now: Date): Promise<void> {
  const hold = await reserveTokens(db, tokens, 1_000_000_000, now);
  if (!hold) throw new Error("reservation refused");
  await settleTokens(db, hold, tokens, now);
}

beforeEach(async () => {
  await resetWithUser(root);
  await createTestUser(root, OTHER);
});

afterAll(async () => {
  await root.$disconnect();
});

describe("periods", () => {
  it("are the UTC hour and the UTC day", () => {
    expect(hourOf(NOW)).toBe("h:2026-11-22T18");
    expect(dayOf(NOW)).toBe("d:2026-11-22");
  });
});

describe("admitMessage", () => {
  it("admits messages up to the hourly limit and refuses the next ones without counting them", async () => {
    for (let i = 0; i < LIMITS.messagesPerHour; i++) expect(await admitMessage(ana, LIMITS, NOW)).toBe("ok");
    expect(await admitMessage(ana, LIMITS, NOW)).toBe("too_many_messages");
    expect(await admitMessage(ana, LIMITS, NOW)).toBe("too_many_messages");

    expect(await root.chatUsage.findMany()).toMatchObject([{ period: "h:2026-11-22T18", messages: 3 }]);
  });

  it("starts over in the next hour", async () => {
    for (let i = 0; i <= LIMITS.messagesPerHour; i++) await admitMessage(ana, LIMITS, NOW);
    expect(await admitMessage(ana, LIMITS, at("2026-11-22T19:00:00.000Z"))).toBe("ok");
  });

  it("cannot be passed by messages sent in parallel", async () => {
    const outcomes = await Promise.all(Array.from({ length: 12 }, () => admitMessage(ana, LIMITS, NOW)));
    expect(outcomes.filter((outcome) => outcome === "ok")).toHaveLength(LIMITS.messagesPerHour);
    expect(outcomes.filter((outcome) => outcome === "too_many_messages")).toHaveLength(12 - LIMITS.messagesPerHour);
  });

  it("refuses once the daily tokens are spent, and admits again the next day", async () => {
    await spend(ana, 999, NOW);
    expect(await admitMessage(ana, LIMITS, NOW)).toBe("ok");
    await spend(ana, 1, NOW);

    expect(await admitMessage(ana, LIMITS, at("2026-11-22T23:59:00.000Z"))).toBe("out_of_tokens");
    expect(await admitMessage(ana, LIMITS, at("2026-11-23T00:00:00.000Z"))).toBe("ok");
  });

  it("counts each user apart", async () => {
    for (let i = 0; i <= LIMITS.messagesPerHour; i++) await admitMessage(ana, LIMITS, NOW);
    await spend(ana, 1000, NOW);

    expect(await admitMessage(bia, LIMITS, NOW)).toBe("ok");
    expect(await tokensToday(bia, NOW)).toBe(0);
  });

  it("drops counters older than two days and keeps the recent ones", async () => {
    await admitMessage(ana, LIMITS, at("2026-11-19T10:00:00.000Z"));
    await spend(ana, 10, at("2026-11-19T10:00:00.000Z"));
    await spend(ana, 10, at("2026-11-21T10:00:00.000Z"));

    await admitMessage(ana, LIMITS, NOW);

    expect((await ana.chatUsage.findMany({ orderBy: { period: "asc" } })).map((row) => row.period)).toEqual(["d:2026-11-21", "h:2026-11-22T18"]);
  });
});

describe("reserveTokens", () => {
  const LIMIT = 1000;
  const granted = async (amount: number, db = ana, now = NOW): Promise<boolean> => (await reserveTokens(db, amount, LIMIT, now)) !== null;

  it("reserves while the day's total fits and refuses, without changing anything, when it would not", async () => {
    expect(await granted(600)).toBe(true);
    expect(await granted(400)).toBe(true);
    expect(await granted(1)).toBe(false);
    expect(await tokensToday(ana, NOW)).toBe(1000);
    expect(await ana.chatHold.count()).toBe(2);
  });

  it("refuses a first reservation larger than the whole day", async () => {
    expect(await granted(LIMIT + 1)).toBe(false);
    expect(await ana.chatUsage.count()).toBe(0);
    expect(await ana.chatHold.count()).toBe(0);
  });

  it("never lets parallel reservations exceed the limit between them", async () => {
    const results = await Promise.all(Array.from({ length: 10 }, () => granted(300)));

    expect(results.filter(Boolean)).toHaveLength(3);
    expect(await tokensToday(ana, NOW)).toBe(900);
    expect(await ana.chatHold.count()).toBe(3);
  });

  it("keeps each user's day apart and starts a new day at midnight UTC", async () => {
    await granted(1000);
    expect(await granted(1000, bia)).toBe(true);
    expect(await granted(1000, ana, at("2026-11-23T00:00:00.000Z"))).toBe(true);
  });
});

describe("settleTokens", () => {
  const reserve = async (amount: number, limit = 1000, now = NOW): Promise<string> => {
    const hold = await reserveTokens(ana, amount, limit, now);
    if (!hold) throw new Error("reservation refused");
    return hold;
  };

  it("leaves only what the call cost and makes room for another reservation", async () => {
    await settleTokens(ana, await reserve(800), 150, NOW);

    expect(await tokensToday(ana, NOW)).toBe(150);
    expect(await ana.chatHold.count()).toBe(0);
    expect(await reserveTokens(ana, 800, 1000, NOW)).not.toBeNull();
  });

  it("gives everything back for a call that was not billed", async () => {
    await settleTokens(ana, await reserve(800), 0, NOW);
    expect(await tokensToday(ana, NOW)).toBe(0);
  });

  it("records the whole excess when a call cost more than was set aside, and then refuses new reservations", async () => {
    await settleTokens(ana, await reserve(900), 1160, NOW);

    expect(await tokensToday(ana, NOW)).toBe(1160);
    expect(await reserveTokens(ana, 1, 1000, NOW)).toBeNull();
    expect(await admitMessage(ana, { messagesPerHour: 10, tokensPerDay: 1000 }, NOW)).toBe("out_of_tokens");
  });

  it("corrects the day of the reservation even when the call ends after midnight", async () => {
    const hold = await reserve(500);
    await settleTokens(ana, hold, 120, at("2026-11-23T00:00:05.000Z"));

    expect(await tokensToday(ana, NOW)).toBe(120);
    expect(await tokensToday(ana, at("2026-11-23T00:00:05.000Z"))).toBe(0);
  });

  it("settles once: a second settlement of the same reservation only adds its own cost", async () => {
    const hold = await reserve(500);
    await settleTokens(ana, hold, 100, NOW);
    await settleTokens(ana, hold, 0, NOW);
    expect(await tokensToday(ana, NOW)).toBe(100);
  });

  it("cannot settle another user's reservation", async () => {
    const hold = await reserve(500);
    await settleTokens(bia, hold, 0, NOW);

    expect(await tokensToday(ana, NOW)).toBe(500);
    expect(await ana.chatHold.count()).toBe(1);
  });
});

describe("reservations that never report back", () => {
  const LIMIT = 1000;
  const after = (ms: number): Date => new Date(NOW.getTime() + ms);

  it("count for fifteen minutes and then stop counting, at the next reservation or message", async () => {
    await reserveTokens(ana, 900, LIMIT, NOW);

    expect(await reserveTokens(ana, 200, LIMIT, after(HOLD_TTL_MS - 1000))).toBeNull();
    expect(await reserveTokens(ana, 200, LIMIT, after(HOLD_TTL_MS))).not.toBeNull();
    expect(await tokensToday(ana, NOW)).toBe(200);
  });

  it("are released by a new message too, so the user is not locked out for the day", async () => {
    await reserveTokens(ana, 1000, LIMIT, NOW);
    const limits = { messagesPerHour: 10, tokensPerDay: LIMIT };

    expect(await admitMessage(ana, limits, after(60_000))).toBe("out_of_tokens");
    expect(await admitMessage(ana, limits, after(HOLD_TTL_MS))).toBe("ok");
    expect(await ana.chatHold.count()).toBe(0);
  });

  it("are released once even when several requests notice at the same time", async () => {
    await reserveTokens(ana, 400, LIMIT, NOW);
    await reserveTokens(ana, 300, LIMIT, NOW);

    await Promise.all(Array.from({ length: 8 }, () => releaseExpiredHolds(ana, after(HOLD_TTL_MS))));

    expect(await tokensToday(ana, NOW)).toBe(0);
    expect(await ana.chatHold.count()).toBe(0);
  });

  it("leave other reservations and other users alone", async () => {
    await reserveTokens(ana, 400, LIMIT, NOW);
    const recent = await reserveTokens(ana, 300, LIMIT, after(10 * 60_000));
    await reserveTokens(bia, 500, LIMIT, NOW);

    await releaseExpiredHolds(ana, after(HOLD_TTL_MS));

    expect(await tokensToday(ana, NOW)).toBe(300);
    expect((await ana.chatHold.findMany()).map((hold) => hold.id)).toEqual([recent]);
    expect(await tokensToday(bia, NOW)).toBe(500);
  });

  it("add the real cost to the day if the call reports back after its reservation expired", async () => {
    const hold = await reserveTokens(ana, 900, LIMIT, NOW);
    await releaseExpiredHolds(ana, after(HOLD_TTL_MS));

    await settleTokens(ana, hold ?? "", 250, after(HOLD_TTL_MS + 1000));

    expect(await tokensToday(ana, NOW)).toBe(250);
  });
});
