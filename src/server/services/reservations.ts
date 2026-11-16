import type { Cents } from "@/domain/money";
import { checkReservation } from "@/domain/balance";
import { fail, ok, type Result } from "@/domain/result";
import type { PrismaClient } from "@/generated/prisma/client";
import { runCommand, type CommandBody, type CommandReceipt } from "@/server/commands/run-command";
import { toDomainExpense } from "@/server/mappers";
import { balancesOf, loadMoneyState } from "./ledger-state";

type Receipt<T> = Promise<Result<CommandReceipt<T>>>;

// Reserving takes money out of the free balance until it is released or the expense is paid.
// Reserving more than the free balance, or more than the expense still needs, is rejected.
export function reserveForExpenseCommand(input: { expenseId: string; amountCents: Cents }): CommandBody<{ id: string }> {
  return async (tx) => {
    const row = await tx.expense.findFirst({ where: { id: input.expenseId, deletedAt: null } });
    if (!row) return fail("expense_not_found", "Despesa não encontrada.");

    const state = await loadMoneyState(tx);
    const balances = balancesOf(state);
    if (!balances.ok) return balances;
    const allowed = checkReservation(toDomainExpense(row), state.reservations, input.amountCents, balances.value.freeCents);
    if (!allowed.ok) return allowed;

    const created = await tx.reservation.create({ data: { expenseId: row.id, amountCents: input.amountCents } });
    return ok({ type: "reservation.created", payload: { id: created.id, ...input }, result: { id: created.id } });
  };
}

export function reserveForExpense(db: PrismaClient, key: string, input: { expenseId: string; amountCents: Cents }): Receipt<{ id: string }> {
  return runCommand(db, { key, command: "reserveForExpense", params: input }, reserveForExpenseCommand(input));
}

export function releaseReservationCommand(reservationId: string): CommandBody<{ id: string }> {
  return async (tx) => {
    const row = await tx.reservation.findUnique({ where: { id: reservationId } });
    if (!row) return fail("reservation_not_found", "Reserva não encontrada.");
    if (row.status === "released") return fail("already_released", "Esta reserva já foi liberada.");

    await tx.reservation.update({ where: { id: row.id }, data: { status: "released", releasedAt: new Date() } });
    return ok({ type: "reservation.released", payload: { id: row.id }, result: { id: row.id } });
  };
}

export function releaseReservation(db: PrismaClient, key: string, reservationId: string): Receipt<{ id: string }> {
  return runCommand(db, { key, command: "releaseReservation", params: { reservationId } }, releaseReservationCommand(reservationId));
}
