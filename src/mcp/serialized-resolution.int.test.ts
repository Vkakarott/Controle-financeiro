import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { COMMAND_LOCK_ID } from "@/server/commands/run-command";
import { createTestPrisma, resetDatabase } from "@/server/testing/db";
import { callTool, connectTestClient } from "./testing";

const prisma = createTestPrisma();
let client: Client;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

beforeEach(async () => {
  await resetDatabase(prisma);
  client = await connectTestClient(prisma, "2026-11-15");
  await callTool(client, "set_opening_balance", { balance: "1.000" });
  await callTool(client, "create_expense", { name: "Internet", amount: "100", dueDate: "2026-11-10" });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("name resolution under the command lock", () => {
  it("resolves the name after waiting for the lock, so a change made meanwhile is seen", async () => {
    const invoiceId = (await prisma.expense.findFirstOrThrow()).invoiceId;
    let pending: ReturnType<typeof callTool> | undefined;

    // Another command holds the lock; while the tool waits, a second "Internet" appears.
    await prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${COMMAND_LOCK_ID})`;
        pending = callTool(client, "pay_expense", { expense: { name: "internet" } });
        await sleep(300);
        await tx.expense.create({ data: { name: "Internet", amountCents: 10_000, dueDate: new Date("2026-11-20"), invoiceId } });
      },
      { timeout: 10_000 },
    );

    const answer = await pending!;
    expect(answer).toMatchObject({ isError: true, data: { code: "ambiguous" } });
    expect(await prisma.expense.count({ where: { status: "paid" } })).toBe(0);
  });
});
