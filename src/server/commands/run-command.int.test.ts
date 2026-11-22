import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { fail, ok } from "@/domain/result";
import { createTestPrisma, resetWithUser, testUserDb } from "@/server/testing/db";
import { describeRequest, runCommand } from "./run-command";

const root = createTestPrisma();
const prisma = testUserDb(root);

beforeEach(async () => {
  await resetWithUser(root);
});

afterAll(async () => {
  await root.$disconnect();
});

const req = (key: string, params: unknown = {}) => ({ key, command: "test", params });

const createCategory = (name: string) => (tx: Parameters<Parameters<typeof runCommand>[2]>[0]) =>
  tx.category.create({ data: { name } });

describe("runCommand", () => {
  it("writes the change and the ledger event together", async () => {
    const receipt = await runCommand(prisma, req("k1"), async (tx) => {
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
      runCommand(prisma, req("k1"), async (tx) => {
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
    const receipt = await runCommand(prisma, req("k1"), async (tx) => {
      await createCategory("Casa")(tx);
      return fail("nope", "Não pode.");
    });

    expect(receipt).toEqual({ ok: false, error: { code: "nope", message: "Não pode." } });
    expect(await prisma.category.count()).toBe(0);
    expect(await prisma.ledgerEvent.count()).toBe(0);
  });

  it("rolls everything back when the command throws", async () => {
    await expect(
      runCommand(prisma, req("k1"), async (tx) => {
        await createCategory("Casa")(tx);
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");

    expect(await prisma.category.count()).toBe(0);
    expect(await prisma.ledgerEvent.count()).toBe(0);
  });

  it("lets a failed key be retried later", async () => {
    await runCommand(prisma, req("k1"), async () => fail("nope", "Não pode."));
    const retry = await runCommand(prisma, req("k1"), async () => ok({ type: "t", payload: {}, result: 1 }));
    expect(retry.ok && retry.value.replayed).toBe(false);
  });

  it("runs the command once when the same key arrives concurrently", async () => {
    const run = () =>
      runCommand(prisma, req("same"), async (tx) => {
        const category = await createCategory("Casa")(tx);
        return ok({ type: "category.created", payload: {}, result: { id: category.id } });
      });

    const receipts = await Promise.all([run(), run(), run()]);

    expect(receipts.every((r) => r.ok)).toBe(true);
    expect(await prisma.category.count()).toBe(1);
    expect(receipts.filter((r) => r.ok && !r.value.replayed)).toHaveLength(1);
  });

  it("refuses the same key with another command or other parameters, and writes nothing", async () => {
    const create = (request: { key: string; command: string; params: unknown }) =>
      runCommand(prisma, request, async (tx) => {
        const category = await createCategory(`Casa ${Math.random()}`)(tx);
        return ok({ type: "category.created", payload: {}, result: { id: category.id } });
      });

    expect((await create({ key: "k1", command: "createCategory", params: { name: "Casa", extra: undefined } })).ok).toBe(true);
    const sameRequest = await create({ key: "k1", command: "createCategory", params: { name: "Casa" } });
    expect(sameRequest.ok && sameRequest.value.replayed).toBe(true);

    const reused = { ok: false, error: { code: "idempotency_key_reused" } };
    expect(await create({ key: "k1", command: "createCategory", params: { name: "Lazer" } })).toMatchObject(reused);
    expect(await create({ key: "k1", command: "deleteCategory", params: { name: "Casa" } })).toMatchObject(reused);
    expect(await prisma.category.count()).toBe(1);
    expect(await prisma.ledgerEvent.count()).toBe(1);
  });
});

describe("describeRequest", () => {
  it("hashes equal parameters the same regardless of key order or undefined fields", () => {
    const a = describeRequest("c", { b: 1, a: { y: [1, 2], x: "s" }, z: undefined });
    expect(describeRequest("c", { a: { x: "s", y: [1, 2] }, b: 1 })).toEqual(a);
    expect(describeRequest("c", { a: { x: "s", y: [2, 1] }, b: 1 }).paramsHash).not.toBe(a.paramsHash);
  });
});
