import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { fail, ok } from "@/domain/result";
import { createTestPrisma, resetDatabase } from "@/server/testing/db";
import { runCommand } from "./run-command";

const prisma = createTestPrisma();

beforeEach(async () => {
  await resetDatabase(prisma);
});

afterAll(async () => {
  await prisma.$disconnect();
});

const createCategory = (name: string) => (tx: Parameters<Parameters<typeof runCommand>[2]>[0]) =>
  tx.category.create({ data: { name } });

describe("runCommand", () => {
  it("writes the change and the ledger event together", async () => {
    const receipt = await runCommand(prisma, "k1", async (tx) => {
      const category = await createCategory("Casa")(tx);
      return ok({ type: "category.created", payload: { name: "Casa" }, result: { id: category.id } });
    });

    expect(receipt.ok && receipt.value.replayed).toBe(false);
    expect(await prisma.category.count()).toBe(1);
    const events = await prisma.ledgerEvent.findMany();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ idempotencyKey: "k1", type: "category.created" });
  });

  it("returns the stored result and changes nothing when the key repeats", async () => {
    const run = () =>
      runCommand(prisma, "k1", async (tx) => {
        const category = await createCategory("Casa")(tx);
        return ok({ type: "category.created", payload: {}, result: { id: category.id } });
      });

    const first = await run();
    const second = await run();

    expect(first.ok && second.ok && second.value.replayed).toBe(true);
    expect(first.ok && second.ok && second.value.value).toEqual(first.ok && first.value.value);
    expect(await prisma.category.count()).toBe(1);
    expect(await prisma.ledgerEvent.count()).toBe(1);
  });

  it("rolls everything back and records nothing on a domain failure", async () => {
    const receipt = await runCommand(prisma, "k1", async (tx) => {
      await createCategory("Casa")(tx);
      return fail("nope", "Não pode.");
    });

    expect(receipt).toEqual({ ok: false, error: { code: "nope", message: "Não pode." } });
    expect(await prisma.category.count()).toBe(0);
    expect(await prisma.ledgerEvent.count()).toBe(0);
  });

  it("rolls everything back when the command throws", async () => {
    await expect(
      runCommand(prisma, "k1", async (tx) => {
        await createCategory("Casa")(tx);
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");

    expect(await prisma.category.count()).toBe(0);
    expect(await prisma.ledgerEvent.count()).toBe(0);
  });

  it("lets a failed key be retried later", async () => {
    await runCommand(prisma, "k1", async () => fail("nope", "Não pode."));
    const retry = await runCommand(prisma, "k1", async () => ok({ type: "t", payload: {}, result: 1 }));
    expect(retry.ok && retry.value.replayed).toBe(false);
  });

  it("runs the command once when the same key arrives concurrently", async () => {
    const run = () =>
      runCommand(prisma, "same", async (tx) => {
        const category = await createCategory("Casa")(tx);
        return ok({ type: "category.created", payload: {}, result: { id: category.id } });
      });

    const receipts = await Promise.all([run(), run(), run()]);

    expect(receipts.every((r) => r.ok)).toBe(true);
    expect(await prisma.category.count()).toBe(1);
    expect(receipts.filter((r) => r.ok && !r.value.replayed)).toHaveLength(1);
  });
});
