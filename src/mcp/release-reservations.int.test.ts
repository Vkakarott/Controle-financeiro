import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { fail } from "@/domain/result";
import { runCommand } from "@/server/commands/run-command";
import { releaseReservationCommand } from "@/server/services/reservations";
import { createTestPrisma, resetWithUser, testUserDb } from "@/server/testing/db";
import { releaseAllCommand } from "./money-tools";
import { callTool, connectTestClient } from "./testing";

const root = createTestPrisma();
const prisma = testUserDb(root);
let client: Client;

beforeEach(async () => {
  await resetWithUser(root);
  client = await connectTestClient(prisma, "2026-11-15");
  await callTool(client, "set_opening_balance", { balance: "1.000" });
  await callTool(client, "create_expense", { name: "Aluguel", amount: "800", dueDate: "2026-11-20" });
  await callTool(client, "reserve_for_expense", { expense: { name: "aluguel" }, amount: "300" });
  await callTool(client, "reserve_for_expense", { expense: { name: "aluguel" }, amount: "200" });
});

afterAll(async () => {
  await root.$disconnect();
});

const active = () => prisma.reservation.count({ where: { status: "active" } });

describe("release_reservations", () => {
  it("releases every reservation with one ledger event, and a retry is a replay", async () => {
    const args = { expense: { name: "aluguel" }, operationId: "op-release-0001" };
    expect((await callTool(client, "release_reservations", args)).text).toContain("R$ 500,00");
    expect(await active()).toBe(0);

    const retry = await callTool(client, "release_reservations", args);
    expect(retry).toMatchObject({ isError: false });
    expect(retry.text).toContain("Operação repetida");
    expect(await prisma.ledgerEvent.count({ where: { type: "reservations.released" } })).toBe(1);
    expect(await prisma.ledgerEvent.count({ where: { type: "reservation.released" } })).toBe(0);
  });

  it("releases nothing when one release fails halfway", async () => {
    let calls = 0;
    const flaky = (id: string) => {
      calls += 1;
      return calls === 2 ? async () => fail("boom", "Falhou no meio.") : releaseReservationCommand(id);
    };

    const receipt = await runCommand(prisma, { key: "k-flaky", command: "release_reservations", params: {} }, releaseAllCommand({ name: "aluguel" }, flaky));

    expect(receipt).toMatchObject({ ok: false, error: { code: "boom" } });
    expect(calls).toBe(2);
    expect(await active()).toBe(2);
    expect(await prisma.ledgerEvent.count({ where: { idempotencyKey: "k-flaky" } })).toBe(0);
  });
});
