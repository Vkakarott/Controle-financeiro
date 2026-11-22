import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestPrisma, createTestUser, resetWithUser, testUserDb } from "@/server/testing/db";
import { admitMessage, dayOf, hourOf, recordTokens, tokensToday } from "./usage";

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
    await recordTokens(ana, 999, NOW);
    expect(await admitMessage(ana, LIMITS, NOW)).toBe("ok");
    await recordTokens(ana, 1, NOW);

    expect(await admitMessage(ana, LIMITS, at("2026-11-22T23:59:00.000Z"))).toBe("out_of_tokens");
    expect(await admitMessage(ana, LIMITS, at("2026-11-23T00:00:00.000Z"))).toBe("ok");
  });

  it("counts each user apart", async () => {
    for (let i = 0; i <= LIMITS.messagesPerHour; i++) await admitMessage(ana, LIMITS, NOW);
    await recordTokens(ana, 5000, NOW);

    expect(await admitMessage(bia, LIMITS, NOW)).toBe("ok");
    expect(await tokensToday(bia, NOW)).toBe(0);
  });

  it("drops counters older than two days and keeps the recent ones", async () => {
    await admitMessage(ana, LIMITS, at("2026-11-19T10:00:00.000Z"));
    await recordTokens(ana, 10, at("2026-11-19T10:00:00.000Z"));
    await recordTokens(ana, 10, at("2026-11-21T10:00:00.000Z"));

    await admitMessage(ana, LIMITS, NOW);

    expect((await ana.chatUsage.findMany({ orderBy: { period: "asc" } })).map((row) => row.period)).toEqual(["d:2026-11-21", "h:2026-11-22T18"]);
  });
});

describe("recordTokens", () => {
  it("adds up within the day, also in parallel, and ignores negative amounts", async () => {
    await Promise.all([recordTokens(ana, 100, NOW), recordTokens(ana, 250, NOW), recordTokens(ana, -40, NOW)]);
    expect(await recordTokens(ana, 50.4, NOW)).toBe(400);
    expect(await tokensToday(ana, NOW)).toBe(400);
  });
});
