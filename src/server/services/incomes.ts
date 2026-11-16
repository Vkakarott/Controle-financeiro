import type { IsoDate } from "@/domain/date";
import type { Cents } from "@/domain/money";
import { fail, ok, type Result } from "@/domain/result";
import { checkInvoiceMove, validateIncomeInput, validateReceipt, type IncomeInput } from "@/domain/validation";
import type { PrismaClient } from "@/generated/prisma/client";
import { runCommand, type CommandBody, type CommandReceipt, type Tx } from "@/server/commands/run-command";
import { fromIso, toDomainIncome } from "@/server/mappers";
import { definedOnly } from "./changes";
import { checkCategory, checkCategoryChange } from "./categories";
import { resolveInvoiceId } from "./invoices";

export type CreateIncomeInput = Omit<IncomeInput, "invoiceId"> & { invoiceId?: string };
export type UpdateIncomeInput = Partial<CreateIncomeInput>;

export interface ReceiveIncomeInput {
  incomeId: string;
  receivedAt: IsoDate;
  receivedCents?: Cents; // defaults to the expected amount
}

type Receipt<T> = Promise<Result<CommandReceipt<T>>>;

async function loadIncome(tx: Tx, id: string) {
  const row = await tx.income.findFirst({ where: { id, deletedAt: null } });
  return row ? ok(row) : fail("income_not_found", "Entrada não encontrada.");
}

export function createIncomeCommand(input: CreateIncomeInput): CommandBody<{ id: string }> {
  return async (tx) => {
    const valid = validateIncomeInput({ ...input, invoiceId: input.invoiceId ?? "pending" });
    if (!valid.ok) return valid;
    const invoice = await resolveInvoiceId(tx, input.invoiceId, valid.value.expectedDate);
    if (!invoice.ok) return invoice;
    const category = await checkCategory(tx, valid.value.categoryId);
    if (!category.ok) return category;

    const { name, amountCents, categoryId, expectedDate } = valid.value;
    const row = await tx.income.create({
      data: { name, amountCents, categoryId, invoiceId: invoice.value, expectedDate: fromIso(expectedDate) },
    });
    return ok({ type: "income.created", payload: { id: row.id, ...valid.value, invoiceId: invoice.value }, result: { id: row.id } });
  };
}

export function createIncome(db: PrismaClient, key: string, input: CreateIncomeInput): Receipt<{ id: string }> {
  return runCommand(db, { key, command: "createIncome", params: input }, createIncomeCommand(input));
}

// Changing the expected date does not move the income to another invoice; pass `invoiceId` to do that.
export function updateIncomeCommand(id: string, changes: UpdateIncomeInput): CommandBody<{ id: string }> {
  return async (tx) => {
    const found = await loadIncome(tx, id);
    if (!found.ok) return found;
    if (found.value.status === "received") return fail("income_received", "Entrada já recebida não pode ser alterada.");
    const move = checkInvoiceMove(found.value, changes.invoiceId);
    if (!move.ok) return move;

    const defined = definedOnly(changes);
    const valid = validateIncomeInput({ ...toDomainIncome(found.value), ...defined });
    if (!valid.ok) return valid;
    const invoice = await resolveInvoiceId(tx, changes.invoiceId ?? found.value.invoiceId, valid.value.expectedDate);
    if (!invoice.ok) return invoice;
    const category = await checkCategoryChange(tx, changes.categoryId);
    if (!category.ok) return category;

    const { name, amountCents, categoryId, expectedDate } = valid.value;
    await tx.income.update({
      where: { id },
      data: { name, amountCents, categoryId, invoiceId: invoice.value, expectedDate: fromIso(expectedDate) },
    });
    return ok({ type: "income.updated", payload: { id, changes: defined as Record<string, string | number | null> }, result: { id } });
  };
}

export function updateIncome(db: PrismaClient, key: string, id: string, changes: UpdateIncomeInput): Receipt<{ id: string }> {
  return runCommand(db, { key, command: "updateIncome", params: { id, changes } }, updateIncomeCommand(id, changes));
}

export function deleteIncomeCommand(id: string): CommandBody<{ id: string }> {
  return async (tx) => {
    const found = await loadIncome(tx, id);
    if (!found.ok) return found;
    if (found.value.status === "received") return fail("income_received", "Entrada já recebida não pode ser excluída.");

    await tx.income.update({ where: { id }, data: { deletedAt: new Date() } });
    return ok({ type: "income.deleted", payload: { id }, result: { id } });
  };
}

export function deleteIncome(db: PrismaClient, key: string, id: string): Receipt<{ id: string }> {
  return runCommand(db, { key, command: "deleteIncome", params: { id } }, deleteIncomeCommand(id));
}

export function receiveIncomeCommand(input: ReceiveIncomeInput, today: IsoDate): CommandBody<{ id: string; receivedCents: Cents }> {
  return async (tx) => {
    const found = await loadIncome(tx, input.incomeId);
    if (!found.ok) return found;

    const income = toDomainIncome(found.value);
    const receivedCents = input.receivedCents ?? income.amountCents;
    const valid = validateReceipt(income, receivedCents, input.receivedAt, today);
    if (!valid.ok) return valid;

    await tx.income.update({
      where: { id: income.id },
      data: { status: "received", receivedCents, receivedAt: fromIso(input.receivedAt) },
    });
    const payload = { id: income.id, receivedCents, receivedAt: input.receivedAt };
    return ok({ type: "income.received", payload, result: { id: income.id, receivedCents } });
  };
}

export function receiveIncome(db: PrismaClient, key: string, input: ReceiveIncomeInput, today: IsoDate): Receipt<{ id: string; receivedCents: Cents }> {
  return runCommand(db, { key, command: "receiveIncome", params: input }, receiveIncomeCommand(input, today));
}
