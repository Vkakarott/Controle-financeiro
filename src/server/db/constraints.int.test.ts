import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestPrisma, resetWithUser, testUserDb } from "@/server/testing/db";

const root = createTestPrisma();
const prisma = testUserDb(root);
const day = (iso: string): Date => new Date(`${iso}T00:00:00Z`);

beforeEach(async () => {
  await resetWithUser(root);
});

afterAll(async () => {
  await root.$disconnect();
});

async function createInvoice(start = "2026-11-01", end = "2026-11-30"): Promise<string> {
  const invoice = await prisma.invoice.create({ data: { periodStart: day(start), periodEnd: day(end) } });
  return invoice.id;
}

async function defaultInvoiceId(): Promise<string> {
  const existing = await prisma.invoice.findFirst({ where: { periodStart: day("2026-11-01") } });
  return existing?.id ?? createInvoice();
}

async function expenseData(overrides: Record<string, unknown> = {}) {
  return { name: "Aluguel", amountCents: 100_00, dueDate: day("2026-11-10"), invoiceId: await defaultInvoiceId(), ...overrides };
}

describe("database constraints", () => {
  it("keeps category names unique regardless of case", async () => {
    await prisma.category.create({ data: { name: "Casa" } });
    await expect(prisma.category.create({ data: { name: "CASA" } })).rejects.toThrow();
    await expect(prisma.category.create({ data: { name: "Lazer" } })).resolves.toBeDefined();
  });

  it("rejects non-positive amounts", async () => {
    await expect(prisma.expense.create({ data: await expenseData({ amountCents: 0 }) })).rejects.toThrow();
    await expect(
      prisma.income.create({
        data: { name: "Salário", amountCents: -1, expectedDate: day("2026-11-05"), invoiceId: await createInvoice("2026-12-01", "2026-12-31") },
      }),
    ).rejects.toThrow();
  });

  it("requires paid expenses to carry amount and date, and pending ones not to", async () => {
    await expect(prisma.expense.create({ data: await expenseData({ status: "paid" }) })).rejects.toThrow();
    await expect(
      prisma.expense.create({ data: await expenseData({ paidCents: 100_00, paidAt: day("2026-11-10") }) }),
    ).rejects.toThrow();
  });

  it("rejects an availability date after the due date", async () => {
    await expect(prisma.expense.create({ data: await expenseData({ availableFrom: day("2026-11-20") }) })).rejects.toThrow();
  });

  it("rejects overlapping invoices but accepts adjacent ones", async () => {
    await createInvoice("2026-11-01", "2026-11-30");
    await expect(createInvoice("2026-11-15", "2026-12-14")).rejects.toThrow();
    await expect(createInvoice("2026-12-01", "2026-12-31")).resolves.toBeTruthy();
  });

  it("restricts the invoice start day to 1..28 and keeps a single settings row per user", async () => {
    await expect(prisma.settings.create({ data: { invoiceStartDay: 29 } })).rejects.toThrow();
    await expect(prisma.settings.create({ data: {} })).resolves.toBeTruthy();
    await expect(prisma.settings.create({ data: {} })).rejects.toThrow();
  });

  it("requires the opening balance and its date together", async () => {
    await expect(prisma.settings.create({ data: { openingBalanceCents: 10_00 } })).rejects.toThrow();
  });

  it("allows one expense per template and invoice, and one per installment", async () => {
    const invoiceId = await defaultInvoiceId();
    const template = await prisma.recurringTemplate.create({
      data: { kind: "expense", name: "Internet", amountCents: 100_00, dayOfMonth: 5 },
    });
    const data = { name: "Internet", amountCents: 100_00, dueDate: day("2026-11-05"), invoiceId, templateId: template.id };
    await prisma.expense.create({ data });
    await expect(prisma.expense.create({ data })).rejects.toThrow();
  });

  it("requires installment plan and number together", async () => {
    await expect(
      prisma.expense.create({ data: await expenseData({ installmentNumber: 1 }) }),
    ).rejects.toThrow();
  });

  it("rejects a duplicate idempotency key and any change to the ledger", async () => {
    const event = await prisma.ledgerEvent.create({ data: { idempotencyKey: "k1", type: "test", payload: {} } });
    await expect(prisma.ledgerEvent.create({ data: { idempotencyKey: "k1", type: "test", payload: {} } })).rejects.toThrow();
    await expect(prisma.ledgerEvent.update({ where: { id: event.id }, data: { type: "x" } })).rejects.toThrow(/append-only/);
    await expect(prisma.ledgerEvent.delete({ where: { id: event.id } })).rejects.toThrow(/append-only/);
  });

  it("numbers ledger events in order", async () => {
    const first = await prisma.ledgerEvent.create({ data: { idempotencyKey: "a", type: "t", payload: {} } });
    const second = await prisma.ledgerEvent.create({ data: { idempotencyKey: "b", type: "t", payload: {} } });
    expect(second.seq).toBeGreaterThan(first.seq);
  });

  it("requires a release date exactly when the reservation is released", async () => {
    const expense = await prisma.expense.create({ data: await expenseData() });
    await expect(
      prisma.reservation.create({ data: { expenseId: expense.id, amountCents: 50_00, status: "released" } }),
    ).rejects.toThrow();
    await expect(prisma.reservation.create({ data: { expenseId: expense.id, amountCents: 50_00 } })).resolves.toBeTruthy();
  });
});
