import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import type { Tx } from "@/server/commands/run-command";
import type { UserDb } from "@/server/db/user-db";
import { createTestPrisma, resetWithUser, testUserDb } from "@/server/testing/db";
import { INTERNAL_ERROR_MESSAGE } from "./guard";
import { callTool, connectTestClient } from "./testing";

const logged = vi.hoisted(() => vi.fn());
vi.mock("@/server/logger", () => ({ logger: { error: logged, info: vi.fn(), warn: vi.fn() } }));

const root = createTestPrisma();
const prisma = testUserDb(root);

beforeEach(async () => {
  await resetWithUser(root);
  logged.mockClear();
});

afterAll(async () => {
  await root.$disconnect();
});

// A database that fails with the kind of detail Prisma puts in its messages.
const broken = new Proxy({} as UserDb, {
  get: () => {
    throw new Error("Invalid `tx.expense.create()` invocation in /Users/secret/path.ts:40 P2020");
  },
});

type TxCallback = (tx: Tx) => Promise<unknown>;
type TxOptions = { isolationLevel?: Prisma.TransactionIsolationLevel };

// The real database, except that the dashboard read (the REPEATABLE READ transaction, which runs
// after the invoice upkeep has committed) fails.
const failingDashboard = new Proxy(prisma, {
  get(target, prop) {
    if (prop !== "$transaction") return Reflect.get(target, prop);
    return (fn: TxCallback, options?: TxOptions) => {
      if (options?.isolationLevel === Prisma.TransactionIsolationLevel.RepeatableRead) throw new Error("read failed at /Users/secret/dashboard.ts:1");
      return target.$transaction(fn, options);
    };
  },
});

// The real database, except that creating an expense fails inside the command's transaction.
const failingExpenseCreate = new Proxy(prisma, {
  get(target, prop) {
    if (prop !== "$transaction") return Reflect.get(target, prop);
    return (fn: TxCallback, options?: TxOptions) =>
      target.$transaction((tx) => fn(withFailingExpenseCreate(tx)), options);
  },
});

function withFailingExpenseCreate(tx: Tx): Tx {
  const expense = new Proxy(tx.expense, {
    get(delegate, method) {
      if (method === "create") return () => Promise.reject(new Error("Invalid `tx.expense.create()` in /Users/secret/x.ts P2002"));
      return Reflect.get(delegate, method);
    },
  });
  return new Proxy(tx, { get: (t, prop) => (prop === "expense" ? expense : Reflect.get(t, prop)) });
}

describe("tool guard", () => {
  it("answers an unexpected failure generically, logs it, and leaks no internal detail", async () => {
    const client = await connectTestClient(broken, "2026-11-15");
    const answer = await callTool(client, "get_summary");

    expect(answer).toMatchObject({ isError: true, data: { code: "internal_error" } });
    expect(answer.text).not.toMatch(/invocation|secret|P2020|\.ts/);
    expect(logged).toHaveBeenCalledWith(expect.objectContaining({ tool: "get_summary" }), "mcp tool failed");
  });

  it("does not claim that nothing changed when a read fails after the invoice upkeep committed", async () => {
    const client = await connectTestClient(failingDashboard, "2026-11-15");
    const answer = await callTool(client, "get_summary");

    expect(answer).toMatchObject({ isError: true, data: { code: "internal_error" } });
    expect(answer.text).toContain(INTERNAL_ERROR_MESSAGE);
    expect(answer.text).not.toMatch(/nada foi alterado|secret/i);
    expect(await prisma.invoice.count()).toBeGreaterThan(0);
  });

  it("rolls back a write that fails inside its transaction and leaks no detail", async () => {
    const client = await connectTestClient(failingExpenseCreate, "2026-11-15");
    const answer = await callTool(client, "create_expense", { name: "Luz", amount: "100", dueDate: "2026-11-20", operationId: "falha-luz-1" });

    expect(answer).toMatchObject({ isError: true, data: { code: "internal_error" } });
    expect(answer.text).not.toMatch(/invocation|secret|P2002|\.ts/);
    expect(await prisma.expense.count()).toBe(0);
    expect(await prisma.ledgerEvent.count({ where: { idempotencyKey: "mcp:falha-luz-1" } })).toBe(0);
    expect(logged).toHaveBeenCalledWith(expect.objectContaining({ tool: "create_expense" }), "mcp tool failed");
  });

  it("refuses an amount above what the database holds before touching it", async () => {
    const client = await connectTestClient(prisma, "2026-11-15");
    const answer = await callTool(client, "create_expense", { name: "X", amount: "99.999.999,99", dueDate: "2026-11-20" });

    expect(answer).toMatchObject({ isError: true, data: { code: "amount_too_large" } });
    expect(answer.text).not.toMatch(/invocation|prisma/i);
    expect(await prisma.expense.count()).toBe(0);
    expect(logged).not.toHaveBeenCalled();
  });

  it("refuses counts outside the limits", async () => {
    const client = await connectTestClient(prisma, "2026-11-15");
    const plan = { description: "X", installmentAmount: "10", totalInstallments: 1_000_000_000_000, firstDueDate: "2026-11-20" };
    expect(await callTool(client, "create_installment_plan", plan)).toMatchObject({ isError: true, data: { code: "invalid_installments" } });
  });
});
