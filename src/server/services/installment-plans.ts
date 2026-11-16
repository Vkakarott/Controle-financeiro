import { isIsoDate, parseIsoDate, type IsoDate } from "@/domain/date";
import { invoiceKeyContaining, invoicePeriod } from "@/domain/invoice-period";
import { fail, ok, type Result } from "@/domain/result";
import type { InstallmentPlan } from "@/domain/types";
import { validatePlanInput, type PlanInput } from "@/domain/schedule-validation";
import type { PrismaClient } from "@/generated/prisma/client";
import { runCommand, type CommandBody, type CommandReceipt, type Tx } from "@/server/commands/run-command";
import { fromIso, toDomainPlan, toIso } from "@/server/mappers";
import { definedOnly } from "./changes";
import { checkCategory, checkCategoryChange } from "./categories";
import { getInvoiceStartDay } from "./settings";

export type CreatePlanInput = Omit<PlanInput, "dayOfMonth"> & {
  firstDueDate: IsoDate; // due date of installment 1; it picks the invoice where the plan starts
  dayOfMonth?: number; // defaults to the day of firstDueDate
  invoiceId?: string; // explicit invoice of installment 1, when the date alone is ambiguous
};

// Where the plan starts is fixed: to change it, delete the plan and create it again.
export type UpdatePlanInput = Partial<PlanInput>;

type Receipt<T> = Promise<Result<CommandReceipt<T>>>;

async function loadPlan(tx: Tx, id: string) {
  const row = await tx.installmentPlan.findFirst({ where: { id, deletedAt: null } });
  return row ? ok(row) : fail("plan_not_found", "Parcelamento não encontrado.");
}

// Start of the invoice of installment 1. The date may be before the first invoice (a purchase
// already running when the owner started using the app); then the period is computed, not created.
async function firstInvoiceStart(tx: Tx, invoiceId: string | undefined, date: IsoDate): Promise<Result<IsoDate>> {
  if (invoiceId !== undefined) {
    const invoice = await tx.invoice.findUnique({ where: { id: invoiceId } });
    return invoice ? ok(toIso(invoice.periodStart)) : fail("invoice_not_found", "Fatura não encontrada.");
  }
  const day = fromIso(date);
  const containing = await tx.invoice.findFirst({ where: { periodStart: { lte: day }, periodEnd: { gte: day } } });
  if (containing) return ok(toIso(containing.periodStart));
  const startDay = await getInvoiceStartDay(tx);
  return ok(invoicePeriod(startDay, invoiceKeyContaining(startDay, date)).start);
}

function columns(valid: Required<PlanInput>) {
  const { description, amountCents, totalInstallments, categoryId, dayOfMonth, priority } = valid;
  return { description, amountCents, totalInstallments, categoryId, dayOfMonth, priority };
}

// Installments are materialized by ensureInvoices: from the current invoice on, never into past
// ones. Installments that fall in invoices already past are taken as settled outside the app.
export function createInstallmentPlanCommand(input: CreatePlanInput): CommandBody<{ id: string }> {
  return async (tx) => {
    if (!isIsoDate(input.firstDueDate)) return fail("invalid_first_due_date", "Data da primeira parcela inválida.");
    const valid = validatePlanInput({ ...input, dayOfMonth: input.dayOfMonth ?? parseIsoDate(input.firstDueDate).day });
    if (!valid.ok) return valid;
    const start = await firstInvoiceStart(tx, input.invoiceId, input.firstDueDate);
    if (!start.ok) return start;
    const category = await checkCategory(tx, valid.value.categoryId);
    if (!category.ok) return category;

    const row = await tx.installmentPlan.create({ data: { ...columns(valid.value), firstInvoiceStart: fromIso(start.value) } });
    const payload = { id: row.id, ...columns(valid.value), firstInvoiceStart: start.value };
    return ok({ type: "plan.created", payload, result: { id: row.id } });
  };
}

export function createInstallmentPlan(db: PrismaClient, key: string, input: CreatePlanInput): Receipt<{ id: string }> {
  return runCommand(db, { key, command: "createInstallmentPlan", params: input }, createInstallmentPlanCommand(input));
}

// Highest installment already created, deleted ones included (they still happened).
async function lastCreatedInstallment(tx: Tx, planId: string): Promise<number> {
  const last = await tx.expense.aggregate({ where: { installmentPlanId: planId }, _max: { installmentNumber: true } });
  return last._max.installmentNumber ?? 0;
}

// Changes apply to installments created from now on; existing ones keep their values.
// The total can shrink, but never below an installment that already exists.
export function updateInstallmentPlanCommand(id: string, changes: UpdatePlanInput): CommandBody<{ id: string }> {
  return async (tx) => {
    const found = await loadPlan(tx, id);
    if (!found.ok) return found;

    const defined = definedOnly(changes);
    const valid = validatePlanInput({ ...toDomainPlan(found.value), ...defined });
    if (!valid.ok) return valid;
    if (valid.value.totalInstallments < (await lastCreatedInstallment(tx, id))) {
      return fail("installments_below_created", "O total de parcelas não pode ser menor que as parcelas já lançadas.");
    }
    const category = await checkCategoryChange(tx, changes.categoryId);
    if (!category.ok) return category;

    await tx.installmentPlan.update({ where: { id }, data: columns(valid.value) });
    return ok({ type: "plan.updated", payload: { id, changes: defined as Record<string, string | number | null> }, result: { id } });
  };
}

export function updateInstallmentPlan(db: PrismaClient, key: string, id: string, changes: UpdatePlanInput): Receipt<{ id: string }> {
  return runCommand(db, { key, command: "updateInstallmentPlan", params: { id, changes } }, updateInstallmentPlanCommand(id, changes));
}

// Stops future installments. Installments already created stay, like any other entry.
export function deleteInstallmentPlanCommand(id: string): CommandBody<{ id: string }> {
  return async (tx) => {
    const found = await loadPlan(tx, id);
    if (!found.ok) return found;
    await tx.installmentPlan.update({ where: { id }, data: { deletedAt: new Date() } });
    return ok({ type: "plan.deleted", payload: { id }, result: { id } });
  };
}

export function deleteInstallmentPlan(db: PrismaClient, key: string, id: string): Receipt<{ id: string }> {
  return runCommand(db, { key, command: "deleteInstallmentPlan", params: { id } }, deleteInstallmentPlanCommand(id));
}

export interface PlanItem extends InstallmentPlan {
  createdInstallments: number; // installments already launched (deleted ones included)
}

export async function listInstallmentPlans(db: PrismaClient): Promise<PlanItem[]> {
  const [rows, counts] = await Promise.all([
    db.installmentPlan.findMany({ where: { deletedAt: null }, orderBy: [{ firstInvoiceStart: "desc" }, { description: "asc" }] }),
    db.expense.groupBy({ by: ["installmentPlanId"], where: { installmentPlanId: { not: null } }, _count: { _all: true } }),
  ]);
  const created = new Map(counts.map((c) => [c.installmentPlanId, c._count._all]));
  return rows.map((row) => ({ ...toDomainPlan(row), createdInstallments: created.get(row.id) ?? 0 }));
}
