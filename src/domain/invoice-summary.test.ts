import { describe, expect, it } from "vitest";
import {
  invoiceHistory,
  invoiceStatus,
  selectTransitView,
  summarizeInvoice,
  summarizeInvoices,
} from "./invoice-summary";
import { makeExpense, makeIncome, makePaidExpense, makeReceivedIncome, makeReservation } from "./testing/builders";

const october = { id: "inv-out", periodStart: "2026-10-01", periodEnd: "2026-10-31" };
const november = { id: "inv-nov", periodStart: "2026-11-01", periodEnd: "2026-11-30" };
const december = { id: "inv-dez", periodStart: "2026-12-01", periodEnd: "2026-12-31" };
const september = { id: "inv-set", periodStart: "2026-09-01", periodEnd: "2026-09-30" };

describe("invoiceStatus", () => {
  const pending = makeExpense({ invoiceId: "inv-out" });
  const paid = makePaidExpense({ invoiceId: "inv-out" });

  it("is upcoming before the period, open inside it", () => {
    expect(invoiceStatus(december, [], "2026-11-20")).toBe("upcoming");
    expect(invoiceStatus(november, [], "2026-11-01")).toBe("open");
    expect(invoiceStatus(november, [], "2026-11-30")).toBe("open");
  });

  it("is closed after the period while something is still pending", () => {
    expect(invoiceStatus(october, [pending, paid], "2026-11-05")).toBe("closed");
  });

  it("is settled after the period once everything is paid (also when empty)", () => {
    expect(invoiceStatus(october, [paid], "2026-11-05")).toBe("settled");
    expect(invoiceStatus(october, [], "2026-11-05")).toBe("settled");
  });

  it("stays open until the period ends even if all expenses are paid", () => {
    expect(invoiceStatus(november, [makePaidExpense({ invoiceId: "inv-nov" })], "2026-11-10")).toBe("open");
  });

  it("reopens a settled invoice when a new expense is attached to it", () => {
    expect(invoiceStatus(october, [paid, pending], "2026-11-10")).toBe("closed");
  });
});

describe("summarizeInvoice", () => {
  it("computes totals, balance and the gap that is still missing", () => {
    const electricity = makeExpense({ invoiceId: "inv-out", amountCents: 30000 });
    const entries = {
      incomes: [
        makeReceivedIncome({ invoiceId: "inv-out", amountCents: 50000 }),
        makeIncome({ invoiceId: "inv-out", amountCents: 70000 }),
      ],
      expenses: [makePaidExpense({ invoiceId: "inv-out", amountCents: 20000 }), electricity, makeExpense({ invoiceId: "inv-out", amountCents: 80000 })],
      reservations: [makeReservation(electricity.id, { amountCents: 10000 })],
    };
    const summary = summarizeInvoice(october, entries, "2026-11-05");

    expect(summary).toMatchObject({
      invoiceId: "inv-out",
      label: "2026-10",
      status: "closed",
      receivedCents: 50000,
      expectedIncomeCents: 70000,
      paidCents: 20000,
      pendingCents: 110000,
      reservedCents: 10000,
      balanceCents: 30000,
      freeCents: 20000,
      gapCents: 80000,
    });
  });

  it("has no gap when received money already covers what is pending", () => {
    const entries = {
      incomes: [makeReceivedIncome({ invoiceId: "inv-out", amountCents: 100000 })],
      expenses: [makeExpense({ invoiceId: "inv-out", amountCents: 40000 })],
      reservations: [],
    };
    expect(summarizeInvoice(october, entries, "2026-11-05").gapCents).toBe(0);
  });

  it("keeps a negative balance when more was paid than received for that invoice", () => {
    const entries = { incomes: [], expenses: [makePaidExpense({ invoiceId: "inv-out", amountCents: 5000 })], reservations: [] };
    const summary = summarizeInvoice(october, entries, "2026-11-05");
    expect(summary.balanceCents).toBe(-5000);
    expect(summary.gapCents).toBe(0);
  });

  it("ignores reservations of paid expenses", () => {
    const paid = makePaidExpense({ invoiceId: "inv-out" });
    const entries = { incomes: [], expenses: [paid], reservations: [makeReservation(paid.id, { amountCents: 9000 })] };
    expect(summarizeInvoice(october, entries, "2026-11-05").reservedCents).toBe(0);
  });
});

describe("overlapping invoices (closed one still being paid while the new one is open)", () => {
  const today = "2026-11-08";
  const entries = {
    incomes: [
      // received on Nov 5, but explicitly attributed to the closed October invoice
      makeReceivedIncome({ invoiceId: "inv-out", amountCents: 60000, receivedAt: "2026-11-05" }),
      makeIncome({ invoiceId: "inv-nov", amountCents: 500000, expectedDate: "2026-11-30" }),
    ],
    expenses: [
      makeExpense({ invoiceId: "inv-out", amountCents: 90000 }),
      makeExpense({ invoiceId: "inv-nov", amountCents: 20000 }),
    ],
    reservations: [],
  };
  const summaries = summarizeInvoices([september, october, november, december], entries, today);

  it("attributes received money to the invoice it was assigned to, not by date", () => {
    const [, oct, nov] = summaries;
    expect(oct.receivedCents).toBe(60000);
    expect(nov.receivedCents).toBe(0);
    expect(oct.gapCents).toBe(30000);
    expect(nov.gapCents).toBe(20000);
  });

  it("shows the closed and the open invoice together; settled and upcoming stay out", () => {
    const view = selectTransitView(summaries);
    expect(view.closed.map((s) => s.invoiceId)).toEqual(["inv-out"]);
    expect(view.open?.invoiceId).toBe("inv-nov");
  });

  it("drops an invoice from the transit view once it is settled", () => {
    const settledEntries = { ...entries, expenses: [makePaidExpense({ invoiceId: "inv-out" }), ...entries.expenses.slice(1)] };
    const view = selectTransitView(summarizeInvoices([october, november], settledEntries, today));
    expect(view.closed).toEqual([]);
    expect(view.open?.invoiceId).toBe("inv-nov");
  });

  it("keeps every invoice in the history, newest first, with the same totals", () => {
    const history = invoiceHistory(summaries);
    expect(history.map((s) => [s.invoiceId, s.status])).toEqual([
      ["inv-dez", "upcoming"],
      ["inv-nov", "open"],
      ["inv-out", "closed"],
      ["inv-set", "settled"],
    ]);
    const fromHistory = history.find((s) => s.invoiceId === "inv-out");
    const fromTransit = selectTransitView(summaries).closed[0];
    expect(fromHistory).toEqual(fromTransit);
  });

  it("returns no open invoice when none is open", () => {
    expect(selectTransitView([]).open).toBeNull();
  });
});
