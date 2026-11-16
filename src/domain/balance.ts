import type { IsoDate } from "./date";
import { AMOUNT_TOO_LARGE, formatBRL, isStorableCents, sumCents, type Cents } from "./money";
import { fail, ok, type Result } from "./result";
import type { BalanceAdjustment, Expense, Income, Reservation } from "./types";

export interface RealBalanceInput {
  openingBalanceCents: Cents;
  openingDate: IsoDate;
  incomes: readonly Income[];
  expenses: readonly Expense[];
  adjustments?: readonly BalanceAdjustment[];
}

export interface Balances {
  realCents: Cents;
  reservedCents: Cents;
  freeCents: Cents;
}

// Money actually in the account: opening balance plus what came in and minus what went out
// since the opening date, plus manual corrections.
export function realBalance(input: RealBalanceInput): Cents {
  const { openingBalanceCents, openingDate, incomes, expenses, adjustments = [] } = input;
  const received = incomes.filter((i) => i.status === "received" && i.receivedAt !== null && i.receivedAt >= openingDate);
  const paid = expenses.filter((e) => e.status === "paid" && e.paidAt !== null && e.paidAt >= openingDate);
  const adjusted = adjustments.filter((a) => a.date >= openingDate);

  return (
    openingBalanceCents +
    sumCents(received.map((i) => i.receivedCents ?? i.amountCents)) -
    sumCents(paid.map((e) => e.paidCents ?? e.amountCents)) +
    sumCents(adjusted.map((a) => a.deltaCents))
  );
}

// The real balance at the end of a given day: only movements dated up to that day count.
// An adjustment dated in the past must be measured against this, not against today's balance,
// or every movement after that day would be counted twice.
export function realBalanceOn(input: RealBalanceInput, date: IsoDate): Cents {
  return realBalance({
    ...input,
    incomes: input.incomes.filter((i) => i.receivedAt !== null && i.receivedAt <= date),
    expenses: input.expenses.filter((e) => e.paidAt !== null && e.paidAt <= date),
    adjustments: (input.adjustments ?? []).filter((a) => a.date <= date),
  });
}

// Only active reservations of expenses that are still pending count: paying consumes the reservation.
export function reservedBalance(expenses: readonly Expense[], reservations: readonly Reservation[]): Cents {
  const pendingIds = new Set(expenses.filter((e) => e.status === "pending").map((e) => e.id));
  const active = reservations.filter((r) => r.status === "active" && pendingIds.has(r.expenseId));
  return sumCents(active.map((r) => r.amountCents));
}

export function computeBalances(input: RealBalanceInput & { reservations: readonly Reservation[] }): Balances {
  const realCents = realBalance(input);
  const reservedCents = reservedBalance(input.expenses, input.reservations);
  return { realCents, reservedCents, freeCents: realCents - reservedCents };
}

export function reservedForExpense(expenseId: string, reservations: readonly Reservation[]): Cents {
  return sumCents(reservations.filter((r) => r.expenseId === expenseId && r.status === "active").map((r) => r.amountCents));
}

export function reservableCents(expense: Expense, reservations: readonly Reservation[]): Cents {
  if (expense.status === "paid") return 0;
  return Math.max(0, expense.amountCents - reservedForExpense(expense.id, reservations));
}

// An expense cannot cost less than what is already set aside for it: release reservations first.
export function checkAmountCoversReservations(expenseId: string, amountCents: Cents, reservations: readonly Reservation[]): Result<true> {
  const reserved = reservedForExpense(expenseId, reservations);
  return amountCents >= reserved
    ? ok(true)
    : fail("amount_below_reserved", `O valor não pode ficar abaixo do total reservado (${formatBRL(reserved)}). Libere reservas antes.`);
}

export function checkReservation(
  expense: Expense,
  reservations: readonly Reservation[],
  amountCents: Cents,
  freeCents: Cents,
): Result<true> {
  if (expense.status === "paid") return fail("expense_paid", "Despesa já paga não pode ser reservada.");
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) return fail("invalid_amount", "O valor deve ser maior que zero.");
  if (!isStorableCents(amountCents)) return fail("amount_too_large", AMOUNT_TOO_LARGE);
  if (amountCents > reservableCents(expense, reservations)) {
    return fail("exceeds_expense", "A reserva não pode passar do valor da despesa.");
  }
  if (amountCents > freeCents) {
    return fail("insufficient_free_balance", `Saldo livre insuficiente: faltam ${formatBRL(amountCents - freeCents)}.`);
  }
  return ok(true);
}

export function deltaForTargetBalance(currentRealCents: Cents, targetRealCents: Cents): Cents {
  return targetRealCents - currentRealCents;
}
