import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestPrisma, createTestUser, resetWithUser, testUserDb } from "@/server/testing/db";
import { admitMessage, dayOf, hourOf, reserveTokens, settleTokens, tokensToday } from "./usage";

const root = createTestPrisma();
const OTHER = "other-user";
const ana = testUserDb(root);
const bia = testUserDb(root, OTHER);
const NOW = new Date("2026-11-22T18:30:00.000Z");
const LIMITS = { messagesPerHour: 3, tokensPerDay: 1000 };
const at = (iso: string): Date => new Date(iso);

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
    await reserveTokens(ana, 999, LIMITS.tokensPerDay, NOW);
    expect(await admitMessage(ana, LIMITS, NOW)).toBe("ok");
    await reserveTokens(ana, 1, LIMITS.tokensPerDay, NOW);

    expect(await admitMessage(ana, LIMITS, at("2026-11-22T23:59:00.000Z"))).toBe("out_of_tokens");
    expect(await admitMessage(ana, LIMITS, at("2026-11-23T00:00:00.000Z"))).toBe("ok");
  });

  it("counts each user apart", async () => {
    for (let i = 0; i <= LIMITS.messagesPerHour; i++) await admitMessage(ana, LIMITS, NOW);
    await reserveTokens(ana, 1000, LIMITS.tokensPerDay, NOW);

    expect(await admitMessage(bia, LIMITS, NOW)).toBe("ok");
    expect(await tokensToday(bia, NOW)).toBe(0);
  });

  it("drops counters older than two days and keeps the recent ones", async () => {
    await admitMessage(ana, LIMITS, at("2026-11-19T10:00:00.000Z"));
    await reserveTokens(ana, 10, LIMITS.tokensPerDay, at("2026-11-19T10:00:00.000Z"));
    await reserveTokens(ana, 10, LIMITS.tokensPerDay, at("2026-11-21T10:00:00.000Z"));

    await admitMessage(ana, LIMITS, NOW);

    expect((await ana.chatUsage.findMany({ orderBy: { period: "asc" } })).map((row) => row.period)).toEqual(["d:2026-11-21", "h:2026-11-22T18"]);
  });
});

describe("reserveTokens", () => {
  const LIMIT = 1000;

  it("reserves while the day's total fits and refuses, without changing anything, when it would not", async () => {
    expect(await reserveTokens(ana, 600, LIMIT, NOW)).toBe(true);
    expect(await reserveTokens(ana, 400, LIMIT, NOW)).toBe(true);
    expect(await reserveTokens(ana, 1, LIMIT, NOW)).toBe(false);
    expect(await tokensToday(ana, NOW)).toBe(1000);
  });

  it("refuses a first reservation larger than the whole day", async () => {
    expect(await reserveTokens(ana, LIMIT + 1, LIMIT, NOW)).toBe(false);
    expect(await ana.chatUsage.count()).toBe(0);
  });

  it("never lets parallel reservations exceed the limit between them", async () => {
    const granted = await Promise.all(Array.from({ length: 10 }, () => reserveTokens(ana, 300, LIMIT, NOW)));

    expect(granted.filter(Boolean)).toHaveLength(3);
    expect(await tokensToday(ana, NOW)).toBe(900);
  });

  it("keeps each user's day apart and starts a new day at midnight UTC", async () => {
    await reserveTokens(ana, 1000, LIMIT, NOW);
    expect(await reserveTokens(bia, 1000, LIMIT, NOW)).toBe(true);
    expect(await reserveTokens(ana, 1000, LIMIT, at("2026-11-23T00:00:00.000Z"))).toBe(true);
  });
});

describe("settleTokens", () => {
  it("gives back what a call did not use, and makes room for another reservation", async () => {
    await reserveTokens(ana, 800, 1000, NOW);
    await settleTokens(ana, 800, 150, NOW);

    expect(await tokensToday(ana, NOW)).toBe(150);
    expect(await reserveTokens(ana, 800, 1000, NOW)).toBe(true);
  });

  it("adds the difference when a call cost more than was set aside", async () => {
    await reserveTokens(ana, 100, 1000, NOW);
    await settleTokens(ana, 100, 160, NOW);
    expect(await tokensToday(ana, NOW)).toBe(160);
  });

  it("corrects the day of the reservation even when it settles after midnight, and never goes below zero", async () => {
    await reserveTokens(ana, 500, 1000, NOW);
    await settleTokens(ana, 500, 0, NOW);
    await settleTokens(ana, 500, 0, NOW);

    expect(await tokensToday(ana, NOW)).toBe(0);
    expect(await tokensToday(ana, at("2026-11-23T00:00:01.000Z"))).toBe(0);
  });
});
