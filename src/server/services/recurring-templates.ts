import { fail, ok, type Result } from "@/domain/result";
import type { RecurringTemplate } from "@/domain/types";
import { validateTemplateInput, type TemplateInput } from "@/domain/schedule-validation";
import type { PrismaClient } from "@/generated/prisma/client";
import { runCommand, type CommandBody, type CommandReceipt, type Tx } from "@/server/commands/run-command";
import { fromIsoOrNull, toDomainTemplate } from "@/server/mappers";
import { definedOnly } from "./changes";
import { checkCategory, checkCategoryChange } from "./categories";

// The kind is fixed at creation: an income template never turns into an expense one.
export type UpdateTemplateInput = Partial<Omit<TemplateInput, "kind">>;

type Receipt<T> = Promise<Result<CommandReceipt<T>>>;

async function loadTemplate(tx: Tx, id: string) {
  const row = await tx.recurringTemplate.findFirst({ where: { id, deletedAt: null } });
  return row ? ok(row) : fail("template_not_found", "Modelo recorrente não encontrado.");
}

function columns(valid: Required<TemplateInput>) {
  const { name, amountCents, categoryId, dayOfMonth, priority, availableDaysBeforeDue, months } = valid;
  return { name, amountCents, categoryId, dayOfMonth, priority, availableDaysBeforeDue, months, startDate: fromIsoOrNull(valid.startDate) };
}

// Entries are materialized by ensureInvoices: from the current invoice on, never into past ones.
export function createRecurringTemplateCommand(input: TemplateInput): CommandBody<{ id: string }> {
  return async (tx) => {
    const valid = validateTemplateInput(input);
    if (!valid.ok) return valid;
    const category = await checkCategory(tx, valid.value.categoryId);
    if (!category.ok) return category;

    const row = await tx.recurringTemplate.create({ data: { kind: valid.value.kind, ...columns(valid.value) } });
    return ok({ type: "template.created", payload: { id: row.id, ...valid.value }, result: { id: row.id } });
  };
}

export function createRecurringTemplate(db: PrismaClient, key: string, input: TemplateInput): Receipt<{ id: string }> {
  return runCommand(db, { key, command: "createRecurringTemplate", params: input }, createRecurringTemplateCommand(input));
}

// Changes apply to entries materialized from now on. Entries already created (even pending ones)
// keep their values; they are edited one by one like any other entry.
export function updateRecurringTemplateCommand(id: string, changes: UpdateTemplateInput): CommandBody<{ id: string }> {
  return async (tx) => {
    const found = await loadTemplate(tx, id);
    if (!found.ok) return found;

    const defined = definedOnly({ ...changes, kind: undefined });
    const valid = validateTemplateInput({ ...toDomainTemplate(found.value), ...defined });
    if (!valid.ok) return valid;
    const category = await checkCategoryChange(tx, changes.categoryId);
    if (!category.ok) return category;

    await tx.recurringTemplate.update({ where: { id }, data: columns(valid.value) });
    return ok({ type: "template.updated", payload: { id, changes: defined as Record<string, string | number | null> }, result: { id } });
  };
}

export function updateRecurringTemplate(db: PrismaClient, key: string, id: string, changes: UpdateTemplateInput): Receipt<{ id: string }> {
  return runCommand(db, { key, command: "updateRecurringTemplate", params: { id, changes } }, updateRecurringTemplateCommand(id, changes));
}

// Stops future materialization. Entries already created stay, so history and pending bills are kept.
export function deleteRecurringTemplateCommand(id: string): CommandBody<{ id: string }> {
  return async (tx) => {
    const found = await loadTemplate(tx, id);
    if (!found.ok) return found;
    await tx.recurringTemplate.update({ where: { id }, data: { deletedAt: new Date() } });
    return ok({ type: "template.deleted", payload: { id }, result: { id } });
  };
}

export function deleteRecurringTemplate(db: PrismaClient, key: string, id: string): Receipt<{ id: string }> {
  return runCommand(db, { key, command: "deleteRecurringTemplate", params: { id } }, deleteRecurringTemplateCommand(id));
}

// Active templates, expenses first, then by day of the month.
export async function listRecurringTemplates(db: PrismaClient): Promise<RecurringTemplate[]> {
  const rows = await db.recurringTemplate.findMany({ where: { deletedAt: null }, orderBy: [{ kind: "desc" }, { dayOfMonth: "asc" }, { name: "asc" }] });
  return rows.map(toDomainTemplate);
}
