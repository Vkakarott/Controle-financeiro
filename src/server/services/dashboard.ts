import type { Balances } from "@/domain/balance";
import type { IsoDate } from "@/domain/date";
import {
  invoiceHistory,
  selectTransitView,
  summarizeInvoices,
  type InvoiceStatus,
  type InvoiceSummary,
  type TransitView,
} from "@/domain/invoice-summary";
import type { Cents } from "@/domain/money";
import { projectInvoices, type ProjectionRow } from "@/domain/projection";
import { reservedForExpense } from "@/domain/balance";
import { compareByDueThenPriority, upcomingDues, type UpcomingItem } from "@/domain/upcoming";
import type { Expense, Income, Invoice, Reservation } from "@/domain/types";
import { Prisma } from "@/generated/prisma/client";
import type { UserDb } from "@/server/db/user-db";
import type { Tx } from "@/server/commands/run-command";
import { toDomainInvoice, toDomainPlan, toDomainTemplate } from "@/server/mappers";
import { balancesOf, loadMoneyState, type MoneyState } from "./ledger-state";
import { getInvoiceStartDay } from "./settings";

export const DEFAULT_PROJECTION_COUNT = 6;

export interface InvoiceOption {
  invoiceId: string;
  label: string;
  periodStart: IsoDate;
  periodEnd: IsoDate;
  status: InvoiceStatus;
}

export interface InvoiceDetail {
  summary: InvoiceSummary;
  expenses: (Expense & { reservedCents: Cents; activeReservations: Reservation[] })[];
  incomes: Income[];
}

export interface Dashboard {
  today: IsoDate;
  openingBalanceRequired: boolean;
  balances: Balances | null;
  transit: TransitView;
  history: InvoiceSummary[];
  invoiceOptions: InvoiceOption[]; // every invoice, newest first, for the selector
  selected: InvoiceDetail | null;
  upcoming: UpcomingItem[]; // pending expenses of every invoice, by due date then priority
  projection: ProjectionRow[];
}

export interface DashboardOptions {
  invoiceId?: string; // invoice shown in detail; defaults to the open one
  projectionCount?: number;
}

function toOption(summary: InvoiceSummary): InvoiceOption {
  const { invoiceId, label, periodStart, periodEnd, status } = summary;
  return { invoiceId, label, periodStart, periodEnd, status };
}

function pickSelectedId(history: InvoiceSummary[], transit: TransitView, requested?: string): string | null {
  if (requested && history.some((s) => s.invoiceId === requested)) return requested;
  return transit.open?.invoiceId ?? history[0]?.invoiceId ?? null;
}

function detailFor(summary: InvoiceSummary, state: MoneyState): InvoiceDetail {
  const expenses = state.expenses
    .filter((e) => e.invoiceId === summary.invoiceId)
    .sort(compareByDueThenPriority)
    .map((e) => ({
      ...e,
      reservedCents: reservedForExpense(e.id, state.reservations),
      activeReservations: state.reservations.filter((r) => r.expenseId === e.id && r.status === "active"),
    }));
  const incomes = state.incomes
    .filter((i) => i.invoiceId === summary.invoiceId)
    .sort((a, b) => a.expectedDate.localeCompare(b.expectedDate) || a.name.localeCompare(b.name));
  return { summary, expenses, incomes };
}

async function buildProjection(
  db: Tx,
  state: MoneyState,
  invoices: Invoice[],
  balances: Balances | null,
  today: IsoDate,
  count: number,
): Promise<ProjectionRow[]> {
  if (!balances) return [];
  const [startDay, templates, plans] = await Promise.all([
    getInvoiceStartDay(db),
    db.recurringTemplate.findMany({ where: { deletedAt: null } }),
    db.installmentPlan.findMany({ where: { deletedAt: null } }),
  ]);
  return projectInvoices({
    today,
    invoiceStartDay: startDay,
    realBalanceCents: balances.realCents,
    invoices,
    incomes: state.incomes,
    expenses: state.expenses,
    templates: templates.map(toDomainTemplate),
    plans: plans.map(toDomainPlan),
    count,
  });
}

// Read-only snapshot for the screens and the assistant. It does not create anything: call
// ensureInvoices first so the current invoice and its recurring entries exist.
// Every query runs in one REPEATABLE READ transaction, so a command that commits halfway through
// cannot make the balances, the invoices and the projection disagree with each other.
export async function getDashboard(db: UserDb, today: IsoDate, options: DashboardOptions = {}): Promise<Dashboard> {
  return db.$transaction((tx) => readDashboard(tx, today, options), {
    isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
  });
}

async function readDashboard(tx: Tx, today: IsoDate, options: DashboardOptions): Promise<Dashboard> {
  const state = await loadMoneyState(tx);
  const invoices = (await tx.invoice.findMany()).map(toDomainInvoice);
  const summaries = summarizeInvoices(invoices, state, today);
  const history = invoiceHistory(summaries);
  const transit = selectTransitView(summaries);
  const balances = balancesOf(state);
  const realBalances = balances.ok ? balances.value : null;
  const selectedSummary = history.find((s) => s.invoiceId === pickSelectedId(history, transit, options.invoiceId));

  return {
    today,
    openingBalanceRequired: !state.opening,
    balances: realBalances,
    transit,
    history,
    invoiceOptions: history.map(toOption),
    selected: selectedSummary ? detailFor(selectedSummary, state) : null,
    upcoming: upcomingDues(state.expenses, today),
    projection: await buildProjection(tx, state, invoices, realBalances, today, options.projectionCount ?? DEFAULT_PROJECTION_COUNT),
  };
}
