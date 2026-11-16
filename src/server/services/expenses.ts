import { checkAmountCoversReservations } from "@/domain/balance";
import type { IsoDate } from "@/domain/date";
import type { Cents } from "@/domain/money";
import { fail, ok, type Result } from "@/domain/result";
import { checkInvoiceMove, checkPayableToday, validateExpenseInput, validatePayment, type ExpenseInput } from "@/domain/validation";
import type { PrismaClient } from "@/generated/prisma/client";
import { runCommand, type CommandBody, type CommandReceipt, type Tx } from "@/server/commands/run-command";
import { fromIso, fromIsoOrNull, toDomainExpense, toDomainReservation } from "@/server/mappers";
import { definedOnly } from "./changes";
import { checkCategory, checkCategoryChange } from "./categories";
import { resolveInvoiceId } from "./invoices";

export type CreateExpenseInput = Omit<ExpenseInput, "invoiceId"> & { invoiceId?: string };
export type UpdateExpenseInput = Partial<CreateExpenseInput>;

export interface PayExpenseInput {
  expenseId: string;
  paidAt: IsoDate;
  paidCents?: Cents; // defaults to the expense amount
  force?: boolean; // pay even before the release date
}

type Receipt<T> = Promise<Result<CommandReceipt<T>>>;

async function loadExpense(tx: Tx, id: string) {
  const row = await tx.expense.findFirst({ where: { id, deletedAt: null } });
  return row ? ok(row) : fail("expense_not_found", "Despesa não encontrada.");
}

export function createExpenseCommand(input: CreateExpenseInput): CommandBody<{ id: string }> {
  return async (tx) => {
    const valid = validateExpenseInput({ ...input, invoiceId: input.invoiceId ?? "pending" });
    if (!valid.ok) return valid;
    const invoice = await resolveInvoiceId(tx, input.invoiceId, valid.value.dueDate);
    if (!invoice.ok) return invoice;
    const category = await checkCategory(tx, valid.value.categoryId);
    if (!category.ok) return category;

    const { name, amountCents, categoryId, availableFrom, dueDate, priority } = valid.value;
    const row = await tx.expense.create({
      data: { name, amountCents, categoryId, priority, invoiceId: invoice.value, dueDate: fromIso(dueDate), availableFrom: fromIsoOrNull(availableFrom) },
    });
    return ok({ type: "expense.created", payload: { id: row.id, ...valid.value, invoiceId: invoice.value }, result: { id: row.id } });
  };
}

export function createExpense(db: PrismaClient, key: string, input: CreateExpenseInput): Receipt<{ id: string }> {
  return runCommand(db, { key, command: "createExpense", params: input }, createExpenseCommand(input));
}

type ExpenseRow = NonNullable<Awaited<ReturnType<Tx["expense"]["findFirst"]>>>;

async function checkReservationsCovered(tx: Tx, id: string, amountCents: Cents): Promise<Result<true>> {
  const active = await tx.reservation.findMany({ where: { expenseId: id, status: "active" } });
  return checkAmountCoversReservations(id, amountCents, active.map(toDomainReservation));
}

// Everything an update must satisfy, read in the same transaction (and under the command lock).
async function revalidate(tx: Tx, row: ExpenseRow, changes: UpdateExpenseInput) {
  const move = checkInvoiceMove(row, changes.invoiceId);
  if (!move.ok) return move;
  const valid = validateExpenseInput({ ...toDomainExpense(row), ...definedOnly(changes) });
  if (!valid.ok) return valid;
  const category = await checkCategoryChange(tx, changes.categoryId);
  if (!category.ok) return category;
  const covered = await checkReservationsCovered(tx, row.id, valid.value.amountCents);
  if (!covered.ok) return covered;
  const invoice = await resolveInvoiceId(tx, changes.invoiceId ?? row.invoiceId, valid.value.dueDate);
  return invoice.ok ? ok({ ...valid.value, invoiceId: invoice.value }) : invoice;
}

// Changing the due date does not move the expense to another invoice; pass `invoiceId` to do that.
export function updateExpenseCommand(id: string, changes: UpdateExpenseInput): CommandBody<{ id: string }> {
  return async (tx) => {
    const found = await loadExpense(tx, id);
    if (!found.ok) return found;
    if (found.value.status === "paid") return fail("expense_paid", "Despesa já paga não pode ser alterada.");
    const valid = await revalidate(tx, found.value, changes);
    if (!valid.ok) return valid;

    const { name, amountCents, categoryId, availableFrom, dueDate, priority, invoiceId } = valid.value;
    await tx.expense.update({
      where: { id },
      data: { name, amountCents, categoryId, priority, invoiceId, dueDate: fromIso(dueDate), availableFrom: fromIsoOrNull(availableFrom) },
    });
    return ok({ type: "expense.updated", payload: { id, changes: definedOnly(changes) as Record<string, string | number | null> }, result: { id } });
  };
}

export function updateExpense(db: PrismaClient, key: string, id: string, changes: UpdateExpenseInput): Receipt<{ id: string }> {
  return runCommand(db, { key, command: "updateExpense", params: { id, changes } }, updateExpenseCommand(id, changes));
}

export function deleteExpenseCommand(id: string): CommandBody<{ id: string }> {
  return async (tx) => {
    const found = await loadExpense(tx, id);
    if (!found.ok) return found;
    if (found.value.status === "paid") return fail("expense_paid", "Despesa já paga não pode ser excluída.");

    await releaseReservations(tx, id);
    await tx.expense.update({ where: { id }, data: { deletedAt: new Date() } });
    return ok({ type: "expense.deleted", payload: { id }, result: { id } });
  };
}

export function deleteExpense(db: PrismaClient, key: string, id: string): Receipt<{ id: string }> {
  return runCommand(db, { key, command: "deleteExpense", params: { id } }, deleteExpenseCommand(id));
}

async function releaseReservations(tx: Tx, expenseId: string): Promise<void> {
  await tx.reservation.updateMany({
    where: { expenseId, status: "active" },
    data: { status: "released", releasedAt: new Date() },
  });
}

// Paying consumes the reservations of the expense. It never checks the account balance: the real
// balance may legitimately go below zero, and refusing a payment that already happened helps nobody.
// `today` is not part of the input: it is not what the owner asked for, and keeping it out of the
// idempotency hash lets a retry on another day still be recognized as the same request.
export function payExpenseCommand(input: PayExpenseInput, today: IsoDate): CommandBody<{ id: string; paidCents: Cents }> {
  return async (tx) => {
    const found = await loadExpense(tx, input.expenseId);
    if (!found.ok) return found;

    const expense = toDomainExpense(found.value);
    const paidCents = input.paidCents ?? expense.amountCents;
    const valid = validatePayment(expense, paidCents, input.paidAt, today);
    if (!valid.ok) return valid;
    const payable = input.force ? ok(true as const) : checkPayableToday(expense, input.paidAt);
    if (!payable.ok) return payable;

    await tx.expense.update({
      where: { id: expense.id },
      data: { status: "paid", paidCents, paidAt: fromIso(input.paidAt) },
    });
    await releaseReservations(tx, expense.id);
    return ok({ type: "expense.paid", payload: { id: expense.id, paidCents, paidAt: input.paidAt }, result: { id: expense.id, paidCents } });
  };
}

export function payExpense(db: PrismaClient, key: string, input: PayExpenseInput, today: IsoDate): Receipt<{ id: string; paidCents: Cents }> {
  return runCommand(db, { key, command: "payExpense", params: input }, payExpenseCommand(input, today));
}
