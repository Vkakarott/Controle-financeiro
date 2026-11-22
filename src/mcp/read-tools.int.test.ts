import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createExpense } from "@/server/services/expenses";
import { createIncome } from "@/server/services/incomes";
import { createRecurringTemplate } from "@/server/services/recurring-templates";
import { setOpeningBalance } from "@/server/services/settings";
import { createTestPrisma, resetWithUser, testUserDb } from "@/server/testing/db";
import { callTool, connectTestClient } from "./testing";

const root = createTestPrisma();
const prisma = testUserDb(root);
const TODAY = "2026-11-15";
let client: Client;

beforeEach(async () => {
  await resetWithUser(root);
  client = await connectTestClient(prisma, TODAY);
});

afterAll(async () => {
  await root.$disconnect();
});

async function seed(): Promise<void> {
  await setOpeningBalance(prisma, "open", { balanceCents: 200_000, date: "2026-11-01" }, "2026-12-31");
  await createExpense(prisma, "e1", { name: "Wi-Fi", amountCents: 12_000, dueDate: "2026-11-20", priority: "high" });
  await createExpense(prisma, "e2", { name: "Aluguel", amountCents: 150_000, dueDate: "2026-11-10" });
  await createIncome(prisma, "i1", { name: "Salário", amountCents: 500_000, expectedDate: "2026-11-25" });
  await createRecurringTemplate(prisma, "t1", { kind: "expense", name: "Academia", amountCents: 9_000, dayOfMonth: 5 });
}

describe("read tools", () => {
  it("marks read-only only the tools that never write; the others may launch the current invoice, idempotently", async () => {
    const { tools } = await client.listTools();
    const readOnly = tools.filter((t) => t.annotations?.readOnlyHint === true).map((t) => t.name);
    expect(readOnly.sort()).toEqual(["list_registry", "search_entries"]);
    const withUpkeep = ["get_invoice", "get_projection", "get_summary", "get_upcoming", "list_invoices"];
    for (const tool of tools.filter((t) => withUpkeep.includes(t.name))) {
      expect(tool.annotations).toMatchObject({ readOnlyHint: false, idempotentHint: true, destructiveHint: false });
    }
  });

  it("does not write in the read-only tools", async () => {
    await callTool(client, "search_entries", { name: "x" });
    await callTool(client, "list_registry");
    expect(await prisma.invoice.count()).toBe(0);
  });

  it("does write when it reads: the first summary creates the current invoice", async () => {
    expect(await prisma.invoice.count()).toBe(0);
    await callTool(client, "get_summary");
    expect(await prisma.invoice.count()).toBe(1);
  });

  it("asks for the opening balance before anything else", async () => {
    const answer = await callTool(client, "get_summary");
    expect(answer.isError).toBe(false);
    expect(answer.text).toContain("set_opening_balance");
  });

  it("summarizes balances, the open invoice and upcoming dues with money as text", async () => {
    await seed();
    const { data } = await callTool(client, "get_summary");
    expect(data).toMatchObject({
      today: TODAY,
      balances: { real: "R$ 2.000,00", reserved: "R$ 0,00", free: "R$ 2.000,00" },
      openInvoice: { name: "novembro/2026", status: "Aberta", toPay: "R$ 1.710,00" },
    });
    expect((data as { upcoming: { name: string; overdue: boolean }[] }).upcoming.map((u) => [u.name, u.overdue])).toEqual([
      ["Academia", true],
      ["Aluguel", true],
      ["Wi-Fi", false],
    ]);
  });

  it("details an invoice with entry ids and finds entries by loose names", async () => {
    await seed();
    const invoice = await callTool(client, "get_invoice");
    const expenses = (invoice.data as { expenses: { id: string; name: string; origin: string | null }[] }).expenses;
    expect(expenses.map((e) => [e.name, e.origin])).toEqual([
      ["Academia", "recorrência"],
      ["Aluguel", null],
      ["Wi-Fi", null],
    ]);

    const found = await callTool(client, "search_entries", { name: "wifi" });
    expect(found.data).toMatchObject({ expenses: [{ id: expenses[2].id, amount: "R$ 120,00", status: "pendente" }], incomes: [] });
    expect((await callTool(client, "search_entries", { name: "nada" })).text).toContain("Nada encontrado");
  });

  it("refuses an unknown invoice and projects the balance", async () => {
    await seed();
    expect(await callTool(client, "get_invoice", { invoiceId: "nope" })).toMatchObject({ isError: true });
    const projection = await callTool(client, "get_projection", { invoices: 2 });
    expect(projection.data).toHaveLength(2);
    expect((await callTool(client, "list_invoices")).data).toHaveLength(1);
    expect((await callTool(client, "list_registry")).data).toMatchObject({ recurring: [{ name: "Academia", amount: "R$ 90,00" }] });
  });
});
