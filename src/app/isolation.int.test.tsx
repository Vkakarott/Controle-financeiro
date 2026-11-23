import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

// Two accounts against the real pages and the real server actions. Only the session cookie (auth)
// and the database connection (the test one) are replaced; everything from "who is signed in" down
// to the SQL is the code that runs in production.
const mocks = vi.hoisted(() => ({ auth: vi.fn(), revalidatePath: vi.fn() }));

vi.mock("@/auth", () => ({ auth: mocks.auth, signOut: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`REDIRECT ${path}`);
  },
  useRouter: () => ({ push: () => undefined, refresh: () => undefined }),
}));
vi.mock("@/lib/prisma", async () => {
  const { createTestPrisma } = await import("@/server/testing/db");
  return { prisma: createTestPrisma() };
});

import HomePage from "@/app/(app)/page";
import CategoriesPage from "@/app/(app)/categorias/page";
import SettingsPage from "@/app/(app)/configuracoes/page";
import InvoicesPage from "@/app/(app)/faturas/page";
import AppLayout from "@/app/(app)/layout";
import PlansPage from "@/app/(app)/parcelamentos/page";
import TemplatesPage from "@/app/(app)/recorrentes/page";
import { createExpenseAction, deleteExpenseAction, deleteIncomeAction, payExpenseAction, receiveIncomeAction, updateExpenseAction, updateIncomeAction } from "@/app/actions/entries";
import { adjustBalanceAction, releaseReservationAction, reserveAction } from "@/app/actions/money-moves";
import { deleteCategoryAction, deletePlanAction, deleteTemplateAction, renameCategoryAction } from "@/app/actions/registry";
import { setInvoiceStartDayAction } from "@/app/actions/settings";
import type { Result } from "@/domain/result";
import { IDLE, type ActionState } from "@/lib/action-state";
import { prisma } from "@/lib/prisma";
import { today } from "@/server/clock";
import type { UserDb } from "@/server/db/user-db";
import { createCategory } from "@/server/services/categories";
import { createExpense } from "@/server/services/expenses";
import { createIncome } from "@/server/services/incomes";
import { createInstallmentPlan } from "@/server/services/installment-plans";
import { createRecurringTemplate } from "@/server/services/recurring-templates";
import { reserveForExpense } from "@/server/services/reservations";
import { setOpeningBalance } from "@/server/services/settings";
import { createTestUser, resetDatabase, testUserDb } from "@/server/testing/db";

type Action = (state: ActionState, form: FormData) => Promise<ActionState>;

interface Owned {
  categoryId: string;
  expenseId: string;
  incomeId: string;
  templateId: string;
  planId: string;
  reservationId: string;
  invoiceId: string;
}

const signInAs = (id: string): void => void mocks.auth.mockResolvedValue({ user: { id }, expires: "2099-01-01T00:00:00.000Z" });

async function idOf<T extends { id: string }>(call: Promise<Result<{ value: T }>>): Promise<string> {
  const receipt = await call;
  if (!receipt.ok) throw new Error(receipt.error.message);
  return receipt.value.value.id;
}

// The real "today" as the app sees it (the day in São Paulo, not in UTC), because the pages and
// the actions read the real clock.
const TODAY = today();

async function seed(db: UserDb, who: string): Promise<Owned> {
  await setOpeningBalance(db, "open", { balanceCents: 1_000_000, date: TODAY }, TODAY);
  const categoryId = await idOf(createCategory(db, "cat", { name: `Categoria de ${who}` }));
  const expenseId = await idOf(createExpense(db, "exp", { name: `Aluguel de ${who}`, amountCents: 100_000, dueDate: TODAY, categoryId }));
  const incomeId = await idOf(createIncome(db, "inc", { name: `Salário de ${who}`, amountCents: 300_000, expectedDate: TODAY }));
  const templateId = await idOf(createRecurringTemplate(db, "tpl", { kind: "expense", name: `Academia de ${who}`, amountCents: 9_000, dayOfMonth: 5 }));
  const planId = await idOf(createInstallmentPlan(db, "plan", { description: `Geladeira de ${who}`, amountCents: 30_000, totalInstallments: 10, firstDueDate: TODAY }));
  const reservationId = await idOf(reserveForExpense(db, "res", { expenseId, amountCents: 10_000 }));
  const invoiceId = (await db.expense.findUniqueOrThrow({ where: { id: expenseId } })).invoiceId;
  return { categoryId, expenseId, incomeId, templateId, planId, reservationId, invoiceId };
}

let ana: Owned;
let bia: Owned;
let key = 0;

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  data.set("idempotencyKey", `form-${++key}`);
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}

async function everythingOf(userId: string): Promise<unknown> {
  const where = { userId };
  return {
    settings: await prisma.settings.findMany({ where }),
    categories: await prisma.category.findMany({ where, orderBy: { id: "asc" } }),
    invoices: await prisma.invoice.findMany({ where, orderBy: { id: "asc" } }),
    templates: await prisma.recurringTemplate.findMany({ where, orderBy: { id: "asc" } }),
    plans: await prisma.installmentPlan.findMany({ where, orderBy: { id: "asc" } }),
    expenses: await prisma.expense.findMany({ where, orderBy: { id: "asc" } }),
    incomes: await prisma.income.findMany({ where, orderBy: { id: "asc" } }),
    reservations: await prisma.reservation.findMany({ where, orderBy: { id: "asc" } }),
    adjustments: await prisma.balanceAdjustment.findMany({ where, orderBy: { id: "asc" } }),
    ledger: await prisma.ledgerEvent.findMany({ where, orderBy: { seq: "asc" } }),
  };
}

beforeEach(async () => {
  vi.clearAllMocks();
  await resetDatabase(prisma);
  await createTestUser(prisma, "ana");
  await createTestUser(prisma, "bia");
  ana = await seed(testUserDb(prisma, "ana"), "Ana");
  bia = await seed(testUserDb(prisma, "bia"), "Bia");
});

afterAll(async () => {
  await prisma.$disconnect();
});

// Forms a signed-in user could post by hand, aimed at Ana's rows.
function formsAimedAt(target: Owned): [string, Action, Record<string, string>][] {
  return [
    ["update expense", updateExpenseAction, { id: target.expenseId, name: "Invadida", amount: "1.000,00", dueDate: TODAY }],
    ["reserve for expense", reserveAction, { id: target.expenseId, amount: "10,00" }],
    ["release reservation", releaseReservationAction, { id: target.reservationId }],
    ["pay expense", payExpenseAction, { id: target.expenseId, paidAt: TODAY }],
    ["update income", updateIncomeAction, { id: target.incomeId, name: "Invadida", amount: "1,00", expectedDate: TODAY }],
    ["receive income", receiveIncomeAction, { id: target.incomeId, receivedAt: TODAY }],
    ["rename category", renameCategoryAction, { id: target.categoryId, name: "Invadida" }],
    ["delete category", deleteCategoryAction, { id: target.categoryId }],
    ["delete recurring template", deleteTemplateAction, { id: target.templateId }],
    ["delete installment plan", deletePlanAction, { id: target.planId }],
  ];
}

describe("server actions with two accounts", () => {
  it("refuses every form that carries another account's ids and changes nothing there", async () => {
    const before = await everythingOf("ana");
    signInAs("bia");
    const attempts: [string, Action, Record<string, string>][] = [
      ...formsAimedAt(ana),
      ["delete expense", deleteExpenseAction, { id: ana.expenseId }],
      ["delete income", deleteIncomeAction, { id: ana.incomeId }],
      ["create expense in her category", createExpenseAction, { name: "Minha", amount: "1,00", dueDate: TODAY, categoryId: ana.categoryId }],
      ["create expense in her invoice", createExpenseAction, { name: "Minha", amount: "1,00", dueDate: TODAY, invoiceId: ana.invoiceId }],
      ["move own expense to her invoice", updateExpenseAction, { id: bia.expenseId, name: "Minha", amount: "1.000,00", dueDate: TODAY, invoiceId: ana.invoiceId }],
    ];

    // "Not found" is the point: the row exists, but not for this account. Any other refusal (a
    // malformed form, a business rule) would prove nothing about isolation.
    for (const [name, action, values] of attempts) {
      const state = await action(IDLE, form(values));
      expect([name, state.status, /não encontrad/i.test(state.message ?? "")]).toEqual([name, "error", true]);
    }

    expect(await everythingOf("ana")).toEqual(before);
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("accepts the very same forms from the account that owns the rows", async () => {
    signInAs("ana");
    for (const [name, action, values] of formsAimedAt(ana)) {
      const state = await action(IDLE, form(values));
      expect([name, state.status, state.message]).toEqual([name, "ok", expect.any(String)]);
    }
  });

  it("writes what an account creates or configures only into that account", async () => {
    const before = await everythingOf("ana");
    signInAs("bia");

    expect(await createExpenseAction(IDLE, form({ name: "Mercado de Bia", amount: "50,00", dueDate: TODAY }))).toMatchObject({ status: "ok" });
    expect(await setInvoiceStartDayAction(IDLE, form({ day: "10" }))).toMatchObject({ status: "ok" });
    expect(await adjustBalanceAction(IDLE, form({ target: "9.000,00", date: TODAY }))).toMatchObject({ status: "ok" });

    expect(await everythingOf("ana")).toEqual(before);
    expect(await prisma.expense.count({ where: { userId: "bia", name: "Mercado de Bia" } })).toBe(1);
    expect(await prisma.settings.findUniqueOrThrow({ where: { userId: "bia" } })).toMatchObject({ invoiceStartDay: 10 });
    expect(await prisma.balanceAdjustment.count({ where: { userId: "bia" } })).toBe(1);
  });

  it("refuses everything without a session, or with a session for a user that does not exist", async () => {
    const before = [await everythingOf("ana"), await everythingOf("bia")];
    for (const session of [null, { user: {} }, { user: { id: "ghost" } }]) {
      mocks.auth.mockResolvedValue(session);
      for (const [name, action, values] of formsAimedAt(ana)) {
        const state = await action(IDLE, form(values));
        expect([name, state]).toEqual([name, expect.objectContaining({ status: "error", message: "Sua sessão expirou. Entre novamente." })]);
      }
    }
    expect([await everythingOf("ana"), await everythingOf("bia")]).toEqual(before);
  });
});

describe("pages with two accounts", () => {
  const pages: [string, () => Promise<ReactNode>][] = [
    ["panel", () => HomePage({ searchParams: Promise.resolve({}) })],
    ["invoices", () => InvoicesPage()],
    ["recurring", () => TemplatesPage()],
    ["installment plans", () => PlansPage()],
    ["categories", () => CategoriesPage()],
    ["settings", () => SettingsPage()],
  ];
  const render = async (page: () => Promise<ReactNode>): Promise<string> => renderToStaticMarkup(await page());

  it.each(pages)("shows each account only its own data on the %s page", async (_, page) => {
    signInAs("bia");
    const asBia = await render(page);
    signInAs("ana");
    const asAna = await render(page);

    expect(asBia).not.toContain("de Ana");
    expect(asAna).not.toContain("de Bia");
    for (const id of Object.values(ana)) expect(asBia).not.toContain(id);
    for (const id of Object.values(bia)) expect(asAna).not.toContain(id);
  });

  it("really renders the signed-in account's data (so the absence above means something)", async () => {
    signInAs("bia");
    expect(await render(pages[0][1])).toContain("Aluguel de Bia");
    expect(await render(pages[2][1])).toContain("Academia de Bia");
    expect(await render(pages[3][1])).toContain("Geladeira de Bia");
    expect(await render(pages[4][1])).toContain("Categoria de Bia");
  });

  it("ignores another account's invoice id in the panel address", async () => {
    signInAs("bia");
    const html = await render(() => HomePage({ searchParams: Promise.resolve({ fatura: ana.invoiceId }) }));

    expect(html).toContain("Aluguel de Bia");
    expect(html).not.toContain("de Ana");
    expect(html).not.toContain(ana.invoiceId);
  });

  it("shows the signed-in account's name in the header", async () => {
    signInAs("bia");
    const html = renderToStaticMarkup(await AppLayout({ children: null }));
    expect(html).toContain('title="bia@example.com"');
    expect(html).not.toContain("ana@example.com");
  });

  it.each(pages)("redirects the %s page to sign-in without a session or with a session for nobody", async (_, page) => {
    for (const session of [null, { user: { id: "ghost" } }]) {
      mocks.auth.mockResolvedValue(session);
      await expect(page()).rejects.toThrow("REDIRECT /signin");
    }
  });
});
