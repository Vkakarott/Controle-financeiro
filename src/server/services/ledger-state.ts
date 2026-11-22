import { computeBalances, type Balances } from "@/domain/balance";
import type { IsoDate } from "@/domain/date";
import type { Cents } from "@/domain/money";
import { fail, ok, type Result } from "@/domain/result";
import type { BalanceAdjustment, Expense, Income, Reservation } from "@/domain/types";
import type { Tx } from "@/server/commands/run-command";
import { toDomainExpense, toDomainIncome, toDomainReservation, toIso } from "@/server/mappers";

export interface Opening {
  balanceCents: Cents;
  date: IsoDate;
}

export interface MoneyState {
  opening: Opening | null;
  incomes: Income[];
  expenses: Expense[];
  reservations: Reservation[];
  adjustments: BalanceAdjustment[];
}

// Everything the balance depends on. Deleted rows never count; the data set of a single person is small.
export async function loadMoneyState(tx: Tx): Promise<MoneyState> {
  const [settings, incomes, expenses, reservations, adjustments] = await Promise.all([
    tx.settings.findUnique({ where: { userId: tx.$userId } }),
    tx.income.findMany({ where: { deletedAt: null } }),
    tx.expense.findMany({ where: { deletedAt: null } }),
    tx.reservation.findMany({ where: { expense: { deletedAt: null } } }),
    tx.balanceAdjustment.findMany(),
  ]);

  const opening =
    settings?.openingBalanceCents != null && settings.openingDate
      ? { balanceCents: settings.openingBalanceCents, date: toIso(settings.openingDate) }
      : null;

  return {
    opening,
    incomes: incomes.map(toDomainIncome),
    expenses: expenses.map(toDomainExpense),
    reservations: reservations.map(toDomainReservation),
    adjustments: adjustments.map((a) => ({ date: toIso(a.date), deltaCents: a.deltaCents })),
  };
}

export const openingRequired = <T>(): Result<T> => fail("opening_balance_required", "Informe o saldo real da conta antes de continuar.");

export function balancesOf(state: MoneyState): Result<Balances> {
  if (!state.opening) return openingRequired();
  return ok(
    computeBalances({
      openingBalanceCents: state.opening.balanceCents,
      openingDate: state.opening.date,
      incomes: state.incomes,
      expenses: state.expenses,
      reservations: state.reservations,
      adjustments: state.adjustments,
    }),
  );
}
