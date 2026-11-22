import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createAccessToken, revokeAccessToken } from "@/server/auth/access-tokens";
import { createTestPrisma, createTestUser, resetWithUser, testUserDb, TEST_USER_ID } from "@/server/testing/db";
import { handleMcpRequest } from "./http";
import { callTool, connectTestClient } from "./testing";

// Two users, each with their own MCP client (and, for the HTTP endpoint, their own token).
const root = createTestPrisma();
const OTHER = "other-user";
const anaDb = testUserDb(root);
const biaDb = testUserDb(root, OTHER);
const TODAY = "2026-11-15";
let ana: Client;
let bia: Client;

beforeEach(async () => {
  await resetWithUser(root);
  await createTestUser(root, OTHER);
  ana = await connectTestClient(anaDb, TODAY);
  bia = await connectTestClient(biaDb, TODAY);
  await callTool(ana, "set_opening_balance", { balance: "10.000,00" });
  await callTool(ana, "create_category", { name: "Casa" });
  await callTool(ana, "create_expense", { name: "Aluguel da Ana", amount: "1.500,00", dueDate: "2026-11-20", category: "Casa" });
  await callTool(ana, "create_income", { name: "Salário da Ana", amount: "5.000,00", expectedDate: "2026-11-25" });
  await callTool(ana, "create_recurring", { kind: "expense", name: "Academia da Ana", amount: "90,00", dayOfMonth: 5 });
  await callTool(bia, "set_opening_balance", { balance: "200,00" });
});

afterAll(async () => {
  await root.$disconnect();
});

describe("MCP tools of two users", () => {
  it("answers every reading tool with the caller's data only", async () => {
    for (const tool of ["get_summary", "list_invoices", "get_invoice", "get_upcoming", "get_projection", "list_registry"]) {
      const answer = await callTool(bia, tool);
      expect([tool, answer.isError, answer.text.includes("da Ana"), answer.text.includes("Casa")]).toEqual([tool, false, false, false]);
    }
    expect((await callTool(bia, "search_entries", { name: "Ana" })).text).not.toContain("da Ana");
    expect((await callTool(ana, "search_entries", { name: "Aluguel" })).text).toContain("Aluguel da Ana");
  });

  it("reports each user's own balance", async () => {
    expect((await callTool(ana, "get_summary")).data).toMatchObject({ balances: { real: "R$ 10.000,00" } });
    expect((await callTool(bia, "get_summary")).data).toMatchObject({ balances: { real: "R$ 200,00" } });
  });

  it("cannot reach another user's rows by name or by id, and writes nothing", async () => {
    const expense = await anaDb.expense.findFirstOrThrow();
    const income = await anaDb.income.findFirstOrThrow();
    const category = await anaDb.category.findFirstOrThrow();
    const before = JSON.stringify([await root.expense.findMany(), await root.income.findMany(), await root.category.findMany(), await root.recurringTemplate.findMany()]);

    const attempts: [string, Record<string, unknown>][] = [
      ["pay_expense", { expense: { name: "Aluguel da Ana" } }],
      ["pay_expense", { expense: { id: expense.id } }],
      ["update_expense", { expense: { id: expense.id }, name: "Invadida" }],
      ["delete_expense", { expense: { id: expense.id } }],
      ["reserve_for_expense", { expense: { id: expense.id }, amount: "10" }],
      ["release_reservations", { expense: { id: expense.id } }],
      ["receive_income", { income: { id: income.id } }],
      ["update_income", { income: { id: income.id }, name: "Invadida" }],
      ["delete_income", { income: { name: "Salário da Ana" } }],
      ["rename_category", { category: { id: category.id }, newName: "Invadida" }],
      ["delete_category", { category: { name: "Casa" } }],
      ["delete_recurring", { recurring: { name: "Academia da Ana" } }],
      ["get_invoice", { invoiceId: expense.invoiceId }],
      ["create_expense", { name: "Minha", amount: "10", dueDate: "2026-11-20", category: category.id }],
      ["create_expense", { name: "Minha", amount: "10", dueDate: "2026-11-20", invoiceId: expense.invoiceId }],
    ];
    for (const [tool, args] of attempts) {
      const answer = await callTool(bia, tool, args);
      // The refusal may repeat the name the caller typed; it must not add anything of the other user
      // (their amounts, their ids).
      const leaked = /1\.500|5\.000|90,00/.test(answer.text) || [expense.id, income.id].some((id) => answer.text.includes(id) && !JSON.stringify(args).includes(id));
      expect([tool, answer.isError, /not_found/.test(JSON.stringify(answer.data)), leaked]).toEqual([tool, true, true, false]);
    }

    expect(JSON.stringify([await root.expense.findMany(), await root.income.findMany(), await root.category.findMany(), await root.recurringTemplate.findMany()])).toBe(before);
    expect(await biaDb.expense.count()).toBe(0);
  });

  it("lets both users create entries with the same name without ambiguity between them", async () => {
    await callTool(bia, "create_expense", { name: "Aluguel", amount: "100,00", dueDate: "2026-11-20" });
    const paid = await callTool(bia, "pay_expense", { expense: { name: "aluguel" } });

    expect(paid.isError).toBe(false);
    expect(await biaDb.expense.count({ where: { status: "paid" } })).toBe(1);
    expect(await anaDb.expense.count({ where: { status: "paid" } })).toBe(0);
  });
});

describe("the MCP endpoint with two tokens", () => {
  const rpc = (method: string, token: string, params: Record<string, unknown> = {}): Request =>
    new Request("http://localhost/api/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${token}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
  const deps = { prisma: root, today: () => TODAY };

  async function tokenFor(userId: string): Promise<{ id: string; token: string }> {
    const created = await createAccessToken(root, userId, "teste");
    if (!created.ok) throw new Error(created.error.code);
    return created.value;
  }

  async function summary(token: string): Promise<string> {
    const response = await handleMcpRequest(rpc("tools/call", token, { name: "search_entries", arguments: { name: "Aluguel" } }), deps);
    return JSON.stringify(await response.json());
  }

  it("serves each token its own user's data", async () => {
    const anaToken = await tokenFor(TEST_USER_ID);
    const biaToken = await tokenFor(OTHER);

    expect(await summary(anaToken.token)).toContain("Aluguel da Ana");
    expect(await summary(biaToken.token)).not.toContain("Aluguel da Ana");
  });

  it("keeps one user's token working when another user's is revoked", async () => {
    const anaToken = await tokenFor(TEST_USER_ID);
    const biaToken = await tokenFor(OTHER);
    await revokeAccessToken(root, OTHER, biaToken.id);

    expect((await handleMcpRequest(rpc("tools/list", biaToken.token), deps)).status).toBe(401);
    expect((await handleMcpRequest(rpc("tools/list", anaToken.token), deps)).status).toBe(200);
  });

  it("writes through a token only into that token's user", async () => {
    const biaToken = await tokenFor(OTHER);
    const response = await handleMcpRequest(rpc("tools/call", biaToken.token, { name: "create_category", arguments: { name: "Casa" } }), deps);

    expect(response.status).toBe(200);
    expect((await root.category.findMany({ orderBy: { userId: "asc" } })).map((c) => [c.userId, c.name])).toEqual([
      [OTHER, "Casa"],
      [TEST_USER_ID, "Casa"],
    ]);
  });
});
