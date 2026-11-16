import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { createTestPrisma, resetDatabase } from "@/server/testing/db";
import { callTool, connectTestClient } from "./testing";

const logged = vi.hoisted(() => vi.fn());
vi.mock("@/server/logger", () => ({ logger: { error: logged, info: vi.fn(), warn: vi.fn() } }));

const prisma = createTestPrisma();

beforeEach(async () => {
  await resetDatabase(prisma);
  logged.mockClear();
});

afterAll(async () => {
  await prisma.$disconnect();
});

// A database that fails with the kind of detail Prisma puts in its messages.
const broken = new Proxy({} as PrismaClient, {
  get: () => {
    throw new Error("Invalid `tx.expense.create()` invocation in /Users/secret/path.ts:40 P2020");
  },
});

describe("tool guard", () => {
  it("answers an unexpected failure generically, logs it, and leaks no internal detail", async () => {
    const client = await connectTestClient(broken, "2026-11-15");
    const answer = await callTool(client, "get_summary");

    expect(answer).toMatchObject({ isError: true, data: { code: "internal_error" } });
    expect(answer.text).not.toMatch(/invocation|secret|P2020|\.ts/);
    expect(logged).toHaveBeenCalledWith(expect.objectContaining({ tool: "get_summary" }), "mcp tool failed");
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
