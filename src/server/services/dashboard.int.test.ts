import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestPrisma, resetWithUser, testUserDb } from "@/server/testing/db";
import { getDashboard } from "./dashboard";
import { ensureInvoices } from "./ensure-invoices";
import { createExpense, payExpense } from "./expenses";
import { createIncome, receiveIncome } from "./incomes";
import { reserveForExpense } from "./reservations";
import { setOpeningBalance } from "./settings";

const root = createTestPrisma();
const prisma = testUserDb(root);
const TODAY = "2026-11-15";

beforeEach(async () => {
  await resetWithUser(root);
});

afterAll(async () => {
  await root.$disconnect();
});

async function expense(key: string, name: string, amountCents: number, dueDate: string, paidAt?: string): Promise<string> {
  const created = await createExpense(prisma, key, { name, amountCents, dueDate });
  if (!created.ok) throw new Error(created.error.message);
  const { id } = created.value.value;
  if (paidAt) await payExpense(prisma, `pay-${key}`, { expenseId: id, paidAt }, "2026-12-31");
  return id;
}

async function income(key: string, name: string, amountCents: number, expectedDate: string, receivedAt?: string): Promise<void> {
  const created = await createIncome(prisma, key, { name, amountCents, expectedDate });
  if (!created.ok) throw new Error(created.error.message);
  if (receivedAt) await receiveIncome(prisma, `rec-${key}`, { incomeId: created.value.value.id, receivedAt }, "2026-12-31");
}

// September is settled, October is closed (one unpaid bill) and November is open.
async function seedScenario(): Promise<void> {
  await setOpeningBalance(prisma, "open", { balanceCents: 100_000, date: "2026-09-01" }, "2026-12-31");
  await ensureInvoices(prisma, "2026-09-10");
  await expense("e-gas", "Gás", 3_000, "2026-09-10", "2026-09-10");
  await ensureInvoices(prisma, "2026-10-15");
  await expense("e-agua", "Água", 5_000, "2026-10-05", "2026-10-05");
  await expense("e-luz", "Luz", 20_000, "2026-10-20");
  await income("i-sal", "Salário", 300_000, "2026-10-05", "2026-10-05");
  await prisma.recurringTemplate.create({ data: { kind: "expense", name: "Netflix", amountCents: 4_000, dayOfMonth: 28 } });
  await ensureInvoices(prisma, TODAY);
  await expense("e-aluguel", "Aluguel", 150_000, "2026-11-10");
  const internet = await expense("e-net", "Internet", 10_000, "2026-11-20");
  await income("i-freela", "Freela", 50_000, "2026-11-25");
  await reserveForExpense(prisma, "res", { expenseId: internet, amountCents: 4_000 });
}

describe("getDashboard", () => {
  it("asks for the opening balance and shows no balances or projection before it exists", async () => {
    await ensureInvoices(prisma, TODAY);
    const dashboard = await getDashboard(prisma, TODAY);

    expect(dashboard.openingBalanceRequired).toBe(true);
    expect(dashboard.balances).toBeNull();
    expect(dashboard.projection).toEqual([]);
  });

  it("computes real, reserved and free balances", async () => {
    await seedScenario();
    const { balances } = await getDashboard(prisma, TODAY);

    expect(balances).toEqual({ realCents: 392_000, reservedCents: 4_000, freeCents: 388_000 });
  });

  it("puts the closed invoice next to the open one and keeps the settled one out of transit", async () => {
    await seedScenario();
    const { transit } = await getDashboard(prisma, TODAY);

    expect(transit.closed.map((s) => s.label)).toEqual(["2026-10"]);
    expect(transit.open).toMatchObject({ label: "2026-11", status: "open", pendingCents: 164_000, reservedCents: 4_000, expectedIncomeCents: 50_000, gapCents: 164_000 });
    expect(transit.closed[0]).toMatchObject({ receivedCents: 300_000, paidCents: 5_000, pendingCents: 20_000, balanceCents: 295_000, gapCents: 0 });
  });

  it("lists every invoice in the history, newest first, and offers them all in the selector", async () => {
    await seedScenario();
    const dashboard = await getDashboard(prisma, TODAY);

    expect(dashboard.history.map((s) => [s.label, s.status])).toEqual([
      ["2026-11", "open"],
      ["2026-10", "closed"],
      ["2026-09", "settled"],
    ]);
    expect(dashboard.invoiceOptions.map((o) => o.label)).toEqual(["2026-11", "2026-10", "2026-09"]);
  });

  it("shows the open invoice in detail by default and any invoice on request", async () => {
    await seedScenario();
    const open = await getDashboard(prisma, TODAY);
    expect(open.selected?.summary.label).toBe("2026-11");
    expect(open.selected?.expenses.map((e) => [e.name, e.reservedCents])).toEqual([
      ["Aluguel", 0],
      ["Internet", 4_000],
      ["Netflix", 0],
    ]);
    const internet = open.selected?.expenses.find((e) => e.name === "Internet");
    expect(internet?.activeReservations).toEqual([{ id: expect.any(String), expenseId: internet?.id, amountCents: 4_000, status: "active" }]);

    const settled = open.invoiceOptions.find((o) => o.label === "2026-09");
    const september = await getDashboard(prisma, TODAY, { invoiceId: settled?.invoiceId });
    expect(september.selected?.summary).toMatchObject({ label: "2026-09", status: "settled", paidCents: 3_000 });
    expect(september.selected?.expenses.map((e) => e.name)).toEqual(["Gás"]);
  });

  it("falls back to the open invoice when the requested one does not exist", async () => {
    await seedScenario();
    expect((await getDashboard(prisma, TODAY, { invoiceId: "nope" })).selected?.summary.label).toBe("2026-11");
  });

  it("orders upcoming dues by date, including the closed invoice", async () => {
    await seedScenario();
    const { upcoming } = await getDashboard(prisma, TODAY);

    expect(upcoming.map((u) => [u.expense.name, u.overdue])).toEqual([
      ["Luz", true],
      ["Aluguel", true],
      ["Internet", false],
      ["Netflix", false],
    ]);
  });

  it("projects the balance from the closed invoice through the future", async () => {
    await seedScenario();
    const { projection } = await getDashboard(prisma, TODAY);

    expect(projection).toHaveLength(7);
    expect(projection.slice(0, 4).map((r) => [r.label, r.status, r.endingBalanceCents])).toEqual([
      ["2026-10", "closed", 372_000],
      ["2026-11", "open", 258_000],
      ["2026-12", "upcoming", 254_000],
      ["2027-01", "upcoming", 250_000],
    ]);
    expect(projection[2].invoiceId).toBeNull();
  });

  it("honors the projection length", async () => {
    await seedScenario();
    expect((await getDashboard(prisma, TODAY, { projectionCount: 2 })).projection).toHaveLength(3);
  });
});

describe("getDashboard consistency", () => {
  it("reads from a single snapshot: a command committed halfway through is not seen", async () => {
    await setOpeningBalance(prisma, "open", { balanceCents: 100_000, date: "2026-11-01" }, "2026-12-31");
    await ensureInvoices(prisma, TODAY);
    const before = await getDashboard(prisma, TODAY);
    const writerRoot = createTestPrisma();
    const writer = testUserDb(writerRoot);
    let injected = false;
    // Once the invoices are read, another connection commits a new recurring template, which the
    // projection (read later) would otherwise pick up.
    const racing = prisma.$extends({
      query: {
        invoice: {
          async findMany({ args, query }) {
            const result = await query(args);
            if (!injected) {
              injected = true;
              await writer.recurringTemplate.create({ data: { kind: "expense", name: "Intrusa", amountCents: 5_000, dayOfMonth: 20 } });
            }
            return result;
          },
        },
      },
    }) as unknown as typeof prisma;

    const during = await getDashboard(racing, TODAY);
    await writerRoot.$disconnect();

    expect(injected).toBe(true);
    expect(await prisma.recurringTemplate.count()).toBe(1);
    expect(during.projection).toEqual(before.projection);
  });
});
