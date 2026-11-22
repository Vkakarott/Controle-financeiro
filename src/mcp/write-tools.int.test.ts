import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestPrisma, resetWithUser, testUserDb } from "@/server/testing/db";
import { callTool, connectTestClient } from "./testing";

const root = createTestPrisma();
const prisma = testUserDb(root);
const TODAY = "2026-11-15";
let client: Client;

beforeEach(async () => {
  await resetWithUser(root);
  client = await connectTestClient(prisma, TODAY);
  await callTool(client, "set_opening_balance", { balance: "1.000,00" });
});

afterAll(async () => {
  await root.$disconnect();
});

const call = (name: string, args: Record<string, unknown> = {}) => callTool(client, name, args);

describe("entry tools", () => {
  it("creates an expense with money as text, a category by name and defaults", async () => {
    await call("create_category", { name: "Casa" });
    const created = await call("create_expense", { name: "Wi-Fi", amount: "120,50", dueDate: "2026-11-20", category: "casa" });

    expect(created).toMatchObject({ isError: false });
    expect(created.text).toContain("R$ 120,50");
    const row = await prisma.expense.findFirstOrThrow({ include: { category: true } });
    expect(row).toMatchObject({ amountCents: 12_050, priority: "none", category: { name: "Casa" } });
  });

  it("rejects bad amounts and unknown categories without writing", async () => {
    expect(await call("create_expense", { name: "X", amount: "abc", dueDate: "2026-11-20" })).toMatchObject({ isError: true, data: { code: "invalid_amount" } });
    expect(await call("create_expense", { name: "X", amount: "10", dueDate: "2026-11-20", category: "Nada" })).toMatchObject({ isError: true, data: { code: "not_found" } });
    expect(await prisma.expense.count()).toBe(0);
  });

  it("pays by a loose name, defaults to today and the full amount, and a retry pays nothing more", async () => {
    await call("create_expense", { name: "Wi-Fi", amount: "120", dueDate: "2026-11-20" });
    const pay = { expense: { name: "wifi" }, operationId: "op-pay-wifi-1" };

    expect((await call("pay_expense", pay)).text).toContain("R$ 120,00 em 15/11/2026");
    const retry = await call("pay_expense", pay);
    expect(retry).toMatchObject({ isError: false });
    expect(retry.text).toContain("Operação repetida");
    expect(await prisma.ledgerEvent.count({ where: { type: "expense.paid" } })).toBe(1);
    expect((await call("get_summary")).data).toMatchObject({ balances: { real: "R$ 880,00" } });
  });

  it("refuses a payment dated in the future", async () => {
    await call("create_expense", { name: "Gás", amount: "80", dueDate: "2026-11-20" });
    expect(await call("pay_expense", { expense: { name: "gas" }, paidAt: "2026-11-16" })).toMatchObject({ isError: true, data: { code: "future_paid_at" } });
  });

  it("answers an ambiguous name with candidates and writes nothing", async () => {
    await call("create_expense", { name: "Internet", amount: "100", dueDate: "2026-11-10" });
    await call("create_expense", { name: "Internet", amount: "100", dueDate: "2026-12-10" });

    const ambiguous = await call("pay_expense", { expense: { name: "internet" } });
    expect(ambiguous).toMatchObject({ isError: true, data: { code: "ambiguous" } });
    expect((ambiguous.data as { candidates: unknown[] }).candidates).toHaveLength(2);
    expect(await prisma.expense.count({ where: { status: "paid" } })).toBe(0);

    const december = (await prisma.expense.findFirstOrThrow({ where: { dueDate: new Date("2026-12-10") } })).id;
    expect(await call("pay_expense", { expense: { id: december } })).toMatchObject({ isError: false });
  });

  it("refuses a reused operationId with other arguments or another tool, and writes nothing", async () => {
    await call("create_expense", { name: "Luz", amount: "50", dueDate: "2026-11-20", operationId: "op-same-0001" });
    const reused = { isError: true, data: { code: "idempotency_key_reused" } };

    expect(await call("create_expense", { name: "Água", amount: "30", dueDate: "2026-11-20", operationId: "op-same-0001" })).toMatchObject(reused);
    expect(await call("create_income", { name: "Luz", amount: "50", expectedDate: "2026-11-20", operationId: "op-same-0001" })).toMatchObject(reused);
    expect(await prisma.expense.count()).toBe(1);
    expect(await prisma.income.count()).toBe(0);
  });

  it("updates, receives and deletes", async () => {
    await call("create_expense", { name: "Luz", amount: "50", dueDate: "2026-11-20" });
    await call("create_income", { name: "Salário", amount: "5.000", expectedDate: "2026-11-25" });

    expect(await call("update_expense", { expense: { name: "luz" }, amount: "55", priority: "high" })).toMatchObject({ isError: false });
    expect(await prisma.expense.findFirstOrThrow()).toMatchObject({ amountCents: 5_500, priority: "high" });
    expect((await call("receive_income", { income: { name: "salario" }, amount: "4.800" })).text).toContain("R$ 4.800,00");
    expect(await call("delete_income", { income: { name: "salario" } })).toMatchObject({ isError: true, data: { code: "not_found" } });
    expect(await call("delete_expense", { expense: { name: "luz" } })).toMatchObject({ isError: false });
    expect(await prisma.expense.count({ where: { deletedAt: null } })).toBe(0);
  });
});

describe("money tools", () => {
  it("reserves what is missing by default and releases it", async () => {
    await call("create_expense", { name: "Aluguel", amount: "800", dueDate: "2026-11-20" });
    await call("reserve_for_expense", { expense: { name: "aluguel" }, amount: "300" });
    expect((await call("reserve_for_expense", { expense: { name: "aluguel" } })).text).toContain("R$ 500,00");
    expect((await call("get_summary")).data).toMatchObject({ balances: { reserved: "R$ 800,00", free: "R$ 200,00" } });

    expect((await call("release_reservations", { expense: { name: "aluguel" } })).text).toContain("R$ 800,00");
    expect(await call("release_reservations", { expense: { name: "aluguel" } })).toMatchObject({ isError: true, data: { code: "no_active_reservation" } });
  });

  it("refuses a reservation above the free balance with a message in reais", async () => {
    await call("create_expense", { name: "Carro", amount: "1.500", dueDate: "2026-11-20" });
    const refused = await call("reserve_for_expense", { expense: { name: "carro" } });
    expect(refused).toMatchObject({ isError: true, data: { code: "insufficient_free_balance" } });
    expect(refused.text).toContain("R$ 500,00");
  });

  it("refuses an opening balance dated in the future", async () => {
    await resetWithUser(root);
    expect(await call("set_opening_balance", { balance: "10", date: "2026-11-16" })).toMatchObject({ isError: true, data: { code: "future_opening_date" } });
  });

  it("adjusts the real balance, refuses a second opening balance and sets the start day", async () => {
    expect((await call("adjust_real_balance", { realBalance: "950", reason: "tarifa" })).text).toContain("-R$ 50,00");
    expect(await call("set_opening_balance", { balance: "10" })).toMatchObject({ isError: true, data: { code: "opening_balance_already_set" } });
    expect(await call("set_invoice_start_day", { day: 31 })).toMatchObject({ isError: true, data: { code: "invalid_start_day" } });
    expect(await call("set_invoice_start_day", { day: 10 })).toMatchObject({ isError: false });
  });
});

describe("registry tools", () => {
  it("creates, updates and deletes recurring entries and installment plans", async () => {
    await call("create_recurring", { kind: "expense", name: "Academia", amount: "90", dayOfMonth: 20 });
    expect((await call("get_invoice")).data).toMatchObject({ expenses: [{ name: "Academia", amount: "R$ 90,00", origin: "recorrência" }] });
    expect(await call("update_recurring", { recurring: { name: "academia" }, amount: "95" })).toMatchObject({ isError: false });
    expect((await prisma.recurringTemplate.findFirstOrThrow()).amountCents).toBe(9_500);

    await call("create_installment_plan", { description: "Geladeira", installmentAmount: "300", totalInstallments: 10, firstDueDate: "2026-11-25" });
    expect(await call("update_installment_plan", { plan: { name: "geladeira" }, totalInstallments: 12 })).toMatchObject({ isError: false });
    expect(await call("delete_installment_plan", { plan: { name: "geladeira" } })).toMatchObject({ isError: false });
    expect(await call("delete_recurring", { recurring: { name: "academia" } })).toMatchObject({ isError: false });
    expect((await call("list_registry")).data).toMatchObject({ recurring: [], installmentPlans: [] });
  });

  it("renames and deletes categories by name", async () => {
    await call("create_category", { name: "Mercado" });
    expect(await call("rename_category", { category: { name: "mercado" }, newName: "Supermercado" })).toMatchObject({ isError: false });
    expect(await call("delete_category", { category: { name: "supermercado" } })).toMatchObject({ isError: false });
    expect((await call("create_category", { name: "SUPERMERCADO" })).text).toContain("restaurada");
  });
});
