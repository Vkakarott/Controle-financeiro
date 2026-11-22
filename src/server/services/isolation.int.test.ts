import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { Result } from "@/domain/result";
import type { UserDb } from "@/server/db/user-db";
import { loadPanel } from "@/server/panel";
import { createTestPrisma, createTestUser, resetWithUser, testUserDb, TEST_USER_ID } from "@/server/testing/db";
import { createCategory, deleteCategory, listCategories, renameCategory } from "./categories";
import { ensureInvoices } from "./ensure-invoices";
import { createExpense, deleteExpense, payExpense, updateExpense } from "./expenses";
import { createIncome, deleteIncome, receiveIncome, updateIncome } from "./incomes";
import { createInstallmentPlan, deleteInstallmentPlan, listInstallmentPlans, updateInstallmentPlan } from "./installment-plans";
import { resolveCategory, resolveExpense, resolveIncome, resolvePlan, resolveTemplate, searchEntries } from "./lookup";
import { createRecurringTemplate, deleteRecurringTemplate, listRecurringTemplates, updateRecurringTemplate } from "./recurring-templates";
import { releaseReservation, reserveForExpense } from "./reservations";
import { adjustRealBalance, readSettings, setInvoiceStartDay, setOpeningBalance } from "./settings";

// Two users with the same kind of data. Everything below is user B trying to reach user A's rows,
// or the two of them doing the same thing without affecting each other.
const root = createTestPrisma();
const OTHER = "other-user";
const ana = testUserDb(root);
const bia = testUserDb(root, OTHER);
const TODAY = "2026-11-15";
const FAR = "2026-12-31";

interface Owned {
  categoryId: string;
  expenseId: string;
  incomeId: string;
  templateId: string;
  planId: string;
  reservationId: string;
  invoiceId: string;
}

async function idOf<T extends { id: string }>(call: Promise<Result<{ value: T }>>): Promise<string> {
  const receipt = await call;
  if (!receipt.ok) throw new Error(receipt.error.message);
  return receipt.value.value.id;
}

async function seed(db: UserDb, label: string, openingCents: number): Promise<Owned> {
  await setOpeningBalance(db, "open", { balanceCents: openingCents, date: "2026-11-01" }, FAR);
  const categoryId = await idOf(createCategory(db, "cat", { name: "Mercado" }));
  const expenseId = await idOf(createExpense(db, "exp", { name: `Aluguel ${label}`, amountCents: 100_000, dueDate: "2026-11-20", categoryId }));
  const incomeId = await idOf(createIncome(db, "inc", { name: `Salário ${label}`, amountCents: 300_000, expectedDate: "2026-11-25" }));
  const templateId = await idOf(createRecurringTemplate(db, "tpl", { kind: "expense", name: `Academia ${label}`, amountCents: 9_000, dayOfMonth: 5 }));
  const planId = await idOf(createInstallmentPlan(db, "plan", { description: `Geladeira ${label}`, amountCents: 30_000, totalInstallments: 10, firstDueDate: "2026-11-20" }));
  const reservationId = await idOf(reserveForExpense(db, "res", { expenseId, amountCents: 10_000 }));
  const invoiceId = (await db.expense.findUniqueOrThrow({ where: { id: expenseId } })).invoiceId;
  return { categoryId, expenseId, incomeId, templateId, planId, reservationId, invoiceId };
}

let a: Owned;
let b: Owned;

beforeEach(async () => {
  await resetWithUser(root);
  await createTestUser(root, OTHER);
  a = await seed(ana, "da Ana", 1_000_000);
  b = await seed(bia, "da Bia", 50_000);
});

afterAll(async () => {
  await root.$disconnect();
});

// A snapshot of everything user A owns, to prove an attempt changed nothing.
async function everythingOf(userId: string): Promise<unknown> {
  const where = { userId };
  return {
    settings: await root.settings.findMany({ where }),
    categories: await root.category.findMany({ where, orderBy: { id: "asc" } }),
    invoices: await root.invoice.findMany({ where, orderBy: { id: "asc" } }),
    templates: await root.recurringTemplate.findMany({ where, orderBy: { id: "asc" } }),
    plans: await root.installmentPlan.findMany({ where, orderBy: { id: "asc" } }),
    expenses: await root.expense.findMany({ where, orderBy: { id: "asc" } }),
    incomes: await root.income.findMany({ where, orderBy: { id: "asc" } }),
    reservations: await root.reservation.findMany({ where, orderBy: { id: "asc" } }),
    adjustments: await root.balanceAdjustment.findMany({ where, orderBy: { id: "asc" } }),
    ledger: await root.ledgerEvent.findMany({ where, orderBy: { seq: "asc" } }),
  };
}

describe("writing with another user's ids", () => {
  it("refuses every command aimed at another user's row and changes nothing of theirs", async () => {
    const before = await everythingOf(TEST_USER_ID);
    const attempts: [string, () => Promise<Result<unknown>>][] = [
      ["updateExpense", () => updateExpense(bia, "x1", a.expenseId, { name: "Invadida" })],
      ["deleteExpense", () => deleteExpense(bia, "x2", a.expenseId)],
      ["payExpense", () => payExpense(bia, "x3", { expenseId: a.expenseId, paidAt: TODAY }, FAR)],
      ["updateIncome", () => updateIncome(bia, "x4", a.incomeId, { name: "Invadida" })],
      ["deleteIncome", () => deleteIncome(bia, "x5", a.incomeId)],
      ["receiveIncome", () => receiveIncome(bia, "x6", { incomeId: a.incomeId, receivedAt: TODAY }, FAR)],
      ["reserveForExpense", () => reserveForExpense(bia, "x7", { expenseId: a.expenseId, amountCents: 1_000 })],
      ["releaseReservation", () => releaseReservation(bia, "x8", a.reservationId)],
      ["renameCategory", () => renameCategory(bia, "x9", a.categoryId, { name: "Invadida" })],
      ["deleteCategory", () => deleteCategory(bia, "x10", a.categoryId)],
      ["updateRecurringTemplate", () => updateRecurringTemplate(bia, "x11", a.templateId, { name: "Invadida" })],
      ["deleteRecurringTemplate", () => deleteRecurringTemplate(bia, "x12", a.templateId)],
      ["updateInstallmentPlan", () => updateInstallmentPlan(bia, "x13", a.planId, { description: "Invadida" })],
      ["deleteInstallmentPlan", () => deleteInstallmentPlan(bia, "x14", a.planId)],
    ];

    for (const [name, attempt] of attempts) {
      const result = await attempt();
      expect([name, result.ok, !result.ok && /not_found/.test(result.error.code)]).toEqual([name, false, true]);
    }
    expect(await everythingOf(TEST_USER_ID)).toEqual(before);
  });

  it("refuses a new entry that points to another user's category or invoice", async () => {
    const before = await everythingOf(TEST_USER_ID);
    const expense = { name: "Minha", amountCents: 1_000, dueDate: "2026-11-20" };

    expect(await createExpense(bia, "y1", { ...expense, categoryId: a.categoryId })).toMatchObject({ ok: false, error: { code: "category_not_found" } });
    expect(await createExpense(bia, "y2", { ...expense, invoiceId: a.invoiceId })).toMatchObject({ ok: false, error: { code: "invoice_not_found" } });
    expect(await createIncome(bia, "y3", { name: "Minha", amountCents: 1_000, expectedDate: "2026-11-20", invoiceId: a.invoiceId })).toMatchObject({ ok: false, error: { code: "invoice_not_found" } });
    expect(await updateExpense(bia, "y4", b.expenseId, { categoryId: a.categoryId })).toMatchObject({ ok: false, error: { code: "category_not_found" } });
    expect(await createRecurringTemplate(bia, "y5", { kind: "expense", name: "Minha", amountCents: 1_000, dayOfMonth: 5, categoryId: a.categoryId })).toMatchObject({ ok: false });

    expect(await everythingOf(TEST_USER_ID)).toEqual(before);
    expect((await bia.expense.findMany()).map((e) => e.name)).toEqual(["Aluguel da Bia"]);
  });
});

describe("reading", () => {
  it("lists only the user's own categories, templates and plans", async () => {
    expect((await listCategories(bia)).map((c) => c.id)).toEqual([b.categoryId]);
    expect((await listRecurringTemplates(bia)).map((t) => t.name)).toEqual(["Academia da Bia"]);
    expect((await listInstallmentPlans(bia)).map((p) => p.description)).toEqual(["Geladeira da Bia"]);
  });

  it("resolves names and ids only among the user's own rows", async () => {
    expect(await resolveExpense(bia, { name: "aluguel" })).toMatchObject({ ok: true, value: { id: b.expenseId } });
    expect(await resolveExpense(bia, { id: a.expenseId })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await resolveExpense(bia, { name: "Aluguel da Ana" })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await resolveIncome(bia, { id: a.incomeId })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await resolveCategory(bia, { id: a.categoryId })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await resolveCategory(bia, { name: "Mercado" })).toMatchObject({ ok: true, value: { id: b.categoryId } });
    expect(await resolveTemplate(bia, { id: a.templateId })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await resolvePlan(bia, { id: a.planId })).toMatchObject({ ok: false, error: { code: "not_found" } });
  });

  it("searches only the user's own entries", async () => {
    const found = await searchEntries(bia, "da");
    expect(found.expenses.map((e) => e.name)).toEqual(["Aluguel da Bia"]);
    expect(found.incomes.map((i) => i.name)).toEqual(["Salário da Bia"]);
    expect((await searchEntries(bia, "Ana")).expenses).toEqual([]);
    expect((await searchEntries(bia, "Ana")).incomes).toEqual([]);
  });

  it("shows each user a panel built only from their own money", async () => {
    const [anaPanel, biaPanel] = [await loadPanel(ana, TODAY), await loadPanel(bia, TODAY)];

    expect(anaPanel.dashboard.balances).toMatchObject({ realCents: 1_000_000, reservedCents: 10_000, freeCents: 990_000 });
    expect(biaPanel.dashboard.balances).toMatchObject({ realCents: 50_000, reservedCents: 10_000, freeCents: 40_000 });
    const namesOf = (panel: typeof anaPanel): string[] => [
      ...(panel.dashboard.selected?.expenses.map((e) => e.name) ?? []),
      ...(panel.dashboard.selected?.incomes.map((i) => i.name) ?? []),
      ...panel.dashboard.upcoming.map((u) => JSON.stringify(u)),
    ];
    expect(namesOf(biaPanel).join(" ")).not.toContain("da Ana");
    expect(namesOf(anaPanel).join(" ")).not.toContain("da Bia");
    expect(biaPanel.dashboard.invoiceOptions.map((o) => o.invoiceId)).not.toContain(a.invoiceId);
  });

  it("ignores another user's invoice id in the panel selector", async () => {
    const panel = await loadPanel(bia, TODAY, { invoiceId: a.invoiceId });
    expect(panel.dashboard.selected?.summary.invoiceId).toBe(b.invoiceId);
  });
});

describe("two users doing the same thing", () => {
  it("keeps settings apart", async () => {
    await setInvoiceStartDay(bia, "day", 10);
    expect((await readSettings(bia)).invoiceStartDay).toBe(10);
    expect((await readSettings(ana)).invoiceStartDay).toBe(1);
    expect((await readSettings(ana)).opening).toEqual({ balanceCents: 1_000_000, date: "2026-11-01" });
  });

  it("keeps balance adjustments apart", async () => {
    await adjustRealBalance(bia, "adj", { targetCents: 60_000, date: "2026-11-02" }, FAR);
    expect((await loadPanel(bia, TODAY)).dashboard.balances?.realCents).toBe(60_000);
    expect((await loadPanel(ana, TODAY)).dashboard.balances?.realCents).toBe(1_000_000);
    expect(await ana.balanceAdjustment.count()).toBe(0);
  });

  it("keeps idempotency keys apart: the same key is a new command for the other user, and never a replay of theirs", async () => {
    // Both seeds used the key "exp" for their own expense: neither replayed the other's.
    expect(a.expenseId).not.toBe(b.expenseId);
    // A's key "cat" was createCategory; B using it for something else is not "key reused".
    const result = await createExpense(bia, "open", { name: "Outra", amountCents: 1_000, dueDate: "2026-11-21" });
    expect(result).toMatchObject({ ok: false, error: { code: "idempotency_key_reused" } });
    const fresh = await createExpense(bia, "only-ana-used-this", { name: "Outra", amountCents: 1_000, dueDate: "2026-11-21" });
    expect(fresh).toMatchObject({ ok: true, value: { replayed: false } });
    await createExpense(ana, "shared-key", { name: "Da Ana", amountCents: 1_000, dueDate: "2026-11-21" });
    expect(await createCategory(bia, "shared-key", { name: "Lazer" })).toMatchObject({ ok: true, value: { replayed: false } });
  });

  it("lets both have a category with the same name and the same invoice period", async () => {
    expect((await listCategories(ana)).map((c) => c.name)).toEqual(["Mercado"]);
    expect((await listCategories(bia)).map((c) => c.name)).toEqual(["Mercado"]);
    expect(a.invoiceId).not.toBe(b.invoiceId);
    expect(await root.invoice.count({ where: { periodStart: new Date("2026-11-01T00:00:00Z") } })).toBe(2);
  });

  it("creates invoices and recurring entries only for the user who opens the panel", async () => {
    const anaInvoices = await ana.invoice.count();
    const anaExpenses = await ana.expense.count();

    const ensured = await ensureInvoices(bia, "2027-01-15");

    expect(ensured).toMatchObject({ ok: true });
    expect(await bia.invoice.count()).toBeGreaterThan(1);
    expect((await bia.expense.findMany()).every((e) => e.name.includes("da Bia"))).toBe(true);
    expect(await ana.invoice.count()).toBe(anaInvoices);
    expect(await ana.expense.count()).toBe(anaExpenses);
  });

  it("does not make one user's commands wait for another's", async () => {
    let finished = false;
    await ana.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(727001::int, hashtext(${TEST_USER_ID}))`;
        // While A's command lock is held, B's command runs to the end.
        const result = await createCategory(bia, "while-locked", { name: "Lazer" });
        finished = result.ok;
      },
      { timeout: 10_000 },
    );
    expect(finished).toBe(true);
  });
});
