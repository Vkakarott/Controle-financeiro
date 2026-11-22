import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestPrisma, createTestUser, resetWithUser, testUserDb } from "@/server/testing/db";
import { HOLD_TTL_MS, admitMessage, dayOf, hourOf, releaseExpiredHolds, reserveForMessage, settleMessage, tokensToday } from "./usage";

const root = createTestPrisma();
const OTHER = "other-user";
const ana = testUserDb(root);
const bia = testUserDb(root, OTHER);
const NOW = new Date("2026-11-22T18:30:00.000Z");
const LIMITS = { messagesPerHour: 3, tokensPerDay: 1000, tokensPerMessage: 1000 };
const at = (iso: string): Date => new Date(iso);

const BIG = 1_000_000_000;

// Tokens really spent: reserved and settled for the same amount.
async function spend(db: typeof ana, tokens: number, now: Date): Promise<void> {
  const reservation = await reserveForMessage(db, { want: tokens, min: tokens, limit: BIG }, now);
  if (!reservation) throw new Error("reservation refused");
  await settleMessage(db, reservation.id, { spent: tokens, inDoubt: 0, limit: BIG }, now);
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

describe("reserveForMessage", () => {
  const LIMIT = 1000;
  const reserve = (want: number, min = want, db = ana, now = NOW) => reserveForMessage(db, { want, min, limit: LIMIT }, now);

  it("reserves what the message wants while it fits in the day", async () => {
    expect(await reserve(600)).toMatchObject({ granted: 600 });
    expect(await reserve(400)).toMatchObject({ granted: 400 });
    expect(await tokensToday(ana, NOW)).toBe(1000);
    expect(await ana.chatHold.count()).toBe(2);
  });

  it("reserves what is left of the day when that is less than wanted but enough for the first call", async () => {
    await reserve(700);
    expect(await reserve(600, 200)).toMatchObject({ granted: 300 });
    expect(await tokensToday(ana, NOW)).toBe(1000);
  });

  it("reserves nothing when what is left does not cover the first call", async () => {
    await reserve(700);
    expect(await reserve(600, 301)).toBeNull();
    expect(await reserve(LIMIT + 1, LIMIT + 1, bia)).toBeNull();

    expect(await tokensToday(ana, NOW)).toBe(700);
    expect(await ana.chatHold.count()).toBe(1);
    expect(await tokensToday(bia, NOW)).toBe(0);
  });

  it("never lets parallel messages hold more than the limit between them", async () => {
    const results = await Promise.all(Array.from({ length: 10 }, () => reserve(300, 300)));
    const granted = results.flatMap((reservation) => (reservation ? [reservation.granted] : []));

    expect(granted).toEqual([300, 300, 300]);
    expect(await tokensToday(ana, NOW)).toBe(900);
    expect(await ana.chatHold.count()).toBe(3);
  });

  it("splits what is left among parallel messages without ever passing the limit", async () => {
    const results = await Promise.all(Array.from({ length: 10 }, () => reserve(300, 50)));
    const granted = results.flatMap((reservation) => (reservation ? [reservation.granted] : []));

    expect(granted.sort((x, y) => y - x)).toEqual([300, 300, 300, 100]);
    expect(await tokensToday(ana, NOW)).toBe(LIMIT);
  });

  it("keeps each user's day apart and starts a new day at midnight UTC", async () => {
    await reserve(1000);
    expect(await reserve(1000, 1000, bia)).not.toBeNull();
    expect(await reserve(1000, 1000, ana, at("2026-11-23T00:00:00.000Z"))).not.toBeNull();
  });
});

describe("settleMessage", () => {
  const LIMIT = 1000;
  const reserve = async (want: number, now = NOW): Promise<string> => {
    const reservation = await reserveForMessage(ana, { want, min: want, limit: LIMIT }, now);
    if (!reservation) throw new Error("reservation refused");
    return reservation.id;
  };
  const settle = (id: string, spent: number, inDoubt = 0, now = NOW, db = ana) => settleMessage(db, id, { spent, inDoubt, limit: LIMIT }, now);

  it("leaves only what the message cost and makes room for another", async () => {
    await settle(await reserve(800), 150);

    expect(await tokensToday(ana, NOW)).toBe(150);
    expect(await ana.chatHold.count()).toBe(0);
    expect(await reserveForMessage(ana, { want: 800, min: 800, limit: LIMIT }, NOW)).not.toBeNull();
  });

  it("gives everything back for a message that cost nothing", async () => {
    await settle(await reserve(800), 0);
    expect(await tokensToday(ana, NOW)).toBe(0);
  });

  it("never counts more than was reserved, whatever cost is reported", async () => {
    await settle(await reserve(900), 5000);
    expect(await tokensToday(ana, NOW)).toBe(900);

    await settle(await reserve(100), 100, 5000);
    expect(await tokensToday(ana, NOW)).toBe(LIMIT);
  });

  it("corrects the day of the reservation even when the message ends after midnight", async () => {
    await settle(await reserve(500), 120, 0, at("2026-11-23T00:00:05.000Z"));

    expect(await tokensToday(ana, NOW)).toBe(120);
    expect(await tokensToday(ana, at("2026-11-23T00:00:05.000Z"))).toBe(0);
  });

  it("cannot settle another user's reservation", async () => {
    const id = await reserve(500);
    await settle(id, 0, 0, NOW, bia);

    expect(await tokensToday(ana, NOW)).toBe(500);
    expect(await ana.chatHold.count()).toBe(1);
    expect(await tokensToday(bia, NOW)).toBe(0);
  });

  it("keeps a call in doubt counted for fifteen minutes on top of what was spent, then lets it go", async () => {
    await settle(await reserve(800), 100, 300);

    expect(await tokensToday(ana, NOW)).toBe(400);
    expect(await ana.chatHold.findMany()).toMatchObject([{ tokens: 300 }]);

    await releaseExpiredHolds(ana, new Date(NOW.getTime() + HOLD_TTL_MS));
    expect(await tokensToday(ana, NOW)).toBe(100);
    expect(await ana.chatHold.count()).toBe(0);
  });
});

describe("reservations that never report back", () => {
  const LIMIT = 1000;
  const after = (ms: number): Date => new Date(NOW.getTime() + ms);
  const reserve = (want: number, now = NOW, db = ana) => reserveForMessage(db, { want, min: want, limit: LIMIT }, now);

  it("count for fifteen minutes and then stop counting, at the next reservation or message", async () => {
    await reserve(900);

    expect(await reserve(200, after(HOLD_TTL_MS - 1000))).toBeNull();
    expect(await reserve(200, after(HOLD_TTL_MS))).not.toBeNull();
    expect(await tokensToday(ana, NOW)).toBe(200);
  });

  it("are released by a new message too, so the user is not locked out for the day", async () => {
    await reserve(1000);
    const limits = { messagesPerHour: 10, tokensPerDay: LIMIT, tokensPerMessage: LIMIT };

    expect(await admitMessage(ana, limits, after(60_000))).toBe("out_of_tokens");
    expect(await admitMessage(ana, limits, after(HOLD_TTL_MS))).toBe("ok");
    expect(await ana.chatHold.count()).toBe(0);
  });

  it("are released once even when several requests notice at the same time", async () => {
    await reserve(400);
    await reserve(300);

    await Promise.all(Array.from({ length: 8 }, () => releaseExpiredHolds(ana, after(HOLD_TTL_MS))));

    expect(await tokensToday(ana, NOW)).toBe(0);
    expect(await ana.chatHold.count()).toBe(0);
  });

  it("leave other reservations and other users alone", async () => {
    await reserve(400);
    const recent = await reserve(300, after(10 * 60_000));
    await reserve(500, NOW, bia);

    await releaseExpiredHolds(ana, after(HOLD_TTL_MS));

    expect(await tokensToday(ana, NOW)).toBe(300);
    expect((await ana.chatHold.findMany()).map((hold) => hold.id)).toEqual([recent?.id]);
    expect(await tokensToday(bia, NOW)).toBe(500);
  });

  it("if the message reports back after its reservation expired, count its cost only up to the limit", async () => {
    const late = await reserve(900);
    await releaseExpiredHolds(ana, after(HOLD_TTL_MS));
    // Meanwhile another message took the room.
    const other = await reserveForMessage(ana, { want: 800, min: 800, limit: LIMIT }, after(HOLD_TTL_MS));
    await settleMessage(ana, other?.id ?? "", { spent: 800, inDoubt: 0, limit: LIMIT }, after(HOLD_TTL_MS));

    await settleMessage(ana, late?.id ?? "", { spent: 250, inDoubt: 0, limit: LIMIT }, after(HOLD_TTL_MS + 1000));

    expect(await tokensToday(ana, NOW)).toBe(LIMIT);
  });
});
