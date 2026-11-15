import { reservedForExpense } from "./balance";
import { sumCents, type Cents } from "./money";
import type { Expense, Reservation } from "./types";

export interface Coverage {
  requiredCents: Cents;
  reservedForSelectionCents: Cents;
  availableCents: Cents;
  shortfallCents: Cents;
  surplusCents: Cents;
  ignoredPaidIds: string[];
}

// How much is missing to cover the given expenses.
// `availableCents` is money NOT already reserved (the free balance, or a figure the user states,
// e.g. "tenho R$ 363"). Money already reserved for the selected expenses also counts toward them.
export function computeCoverage(
  expenses: readonly Expense[],
  reservations: readonly Reservation[],
  availableCents: Cents,
): Coverage {
  const pending = expenses.filter((e) => e.status === "pending");
  const requiredCents = sumCents(pending.map((e) => e.amountCents));
  const reservedForSelectionCents = sumCents(pending.map((e) => reservedForExpense(e.id, reservations)));
  const effectiveCents = availableCents + reservedForSelectionCents;

  return {
    requiredCents,
    reservedForSelectionCents,
    availableCents,
    shortfallCents: Math.max(0, requiredCents - effectiveCents),
    surplusCents: Math.max(0, effectiveCents - requiredCents),
    ignoredPaidIds: expenses.filter((e) => e.status === "paid").map((e) => e.id),
  };
}
