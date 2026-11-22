import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createExpense } from "@/server/services/expenses";
import { createTestPrisma, resetWithUser, testUserDb } from "@/server/testing/db";
import { parseExpenseCreate } from "./entries";
import { perform } from "./perform";
import { formOf } from "./test-form";

vi.mock("@/server/logger", () => ({ logger: { error: vi.fn() } }));

const root = createTestPrisma();
const prisma = testUserDb(root);

beforeEach(async () => {
  await resetWithUser(root);
});

afterAll(async () => {
  await root.$disconnect();
});

const submit = (form: FormData) =>
  perform({ authenticated: true, form, parse: parseExpenseCreate, execute: (key, input) => createExpense(prisma, key, input), success: "Despesa criada." });

describe("double submission of a form", () => {
  it("creates the expense once when the same submission (same key) arrives twice at the same time", async () => {
    const form = formOf({ idempotencyKey: "form-key-1", name: "Luz", amount: "50", dueDate: "2026-11-20", priority: "none" });

    const states = await Promise.all([submit(form), submit(form)]);

    expect(states.map((s) => s.status)).toEqual(["ok", "ok"]);
    expect(await prisma.expense.count()).toBe(1);
  });

  it("creates a second expense after the key is renewed", async () => {
    const fields = { name: "Luz", amount: "50", dueDate: "2026-11-20", priority: "none" };
    await submit(formOf({ idempotencyKey: "form-key-1", ...fields }));
    await submit(formOf({ idempotencyKey: "form-key-2", ...fields }));
    expect(await prisma.expense.count()).toBe(2);
  });
});
