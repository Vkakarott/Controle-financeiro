import { fail, ok, type Result } from "@/domain/result";
import type { TemplateInput } from "@/domain/schedule-validation";
import type { CreatePlanInput, UpdatePlanInput } from "@/server/services/installment-plans";
import type { UpdateTemplateInput } from "@/server/services/recurring-templates";
import type { Update } from "./entries";
import { changedCategory, parseId } from "./entries";
import { collect, date, integer, money, optionalDate, optionalInteger, optionalText, priority, text } from "./fields";

export function parseCategoryName(form: FormData): Result<{ name: string }> {
  return collect({ name: text(form, "name", "o nome da categoria") });
}

export function parseCategoryRename(form: FormData): Result<{ id: string; input: { name: string } }> {
  const fields = collect({ id: parseId(form), name: text(form, "name", "o nome da categoria") });
  return fields.ok ? ok({ id: fields.value.id, input: { name: fields.value.name } }) : fields;
}

// Fields shared by create and update. Priority and release days only exist for expenses.
function templateFields(form: FormData, kind: TemplateInput["kind"]) {
  const isExpense = kind === "expense";
  return collect({
    name: text(form, "name", "o nome"),
    amountCents: money(form, "amount", "o valor"),
    dayOfMonth: integer(form, "dayOfMonth", "o dia do mês"),
    priority: isExpense ? priority(form, "priority") : ok(undefined),
    availableDaysBeforeDue: isExpense ? optionalInteger(form, "availableDaysBeforeDue", "os dias de liberação") : ok(null),
    startDate: optionalDate(form, "startDate", "o início"),
    months: optionalInteger(form, "months", "a quantidade de meses"),
  });
}

// Anything other than the two kinds is refused, never silently read as "expense".
function parseKind(form: FormData): Result<TemplateInput["kind"]> {
  const kind = optionalText(form, "kind");
  return kind === "income" || kind === "expense" ? ok(kind) : fail("invalid_kind", "Escolha se é despesa ou entrada.");
}

export function parseTemplateCreate(form: FormData): Result<TemplateInput> {
  const kind = parseKind(form);
  if (!kind.ok) return kind;
  const fields = templateFields(form, kind.value);
  return fields.ok ? ok({ kind: kind.value, ...fields.value, categoryId: optionalText(form, "categoryId") }) : fields;
}

export function parseTemplateUpdate(form: FormData): Result<Update<UpdateTemplateInput>> {
  const id = parseId(form);
  if (!id.ok) return id;
  const kind = parseKind(form);
  if (!kind.ok) return kind;
  const fields = templateFields(form, kind.value);
  return fields.ok ? ok({ id: id.value, changes: { ...fields.value, categoryId: changedCategory(form) } }) : fields;
}

function planFields(form: FormData) {
  return collect({
    description: text(form, "description", "a descrição"),
    amountCents: money(form, "amount", "o valor da parcela"),
    totalInstallments: integer(form, "totalInstallments", "a quantidade de parcelas"),
    priority: priority(form, "priority"),
  });
}

export function parsePlanCreate(form: FormData): Result<CreatePlanInput> {
  const fields = planFields(form);
  const first = date(form, "firstDueDate", "o vencimento da 1ª parcela");
  const day = optionalInteger(form, "dayOfMonth", "o dia do mês");
  if (!fields.ok) return fields;
  if (!first.ok) return first;
  if (!day.ok) return day;
  return ok({
    ...fields.value,
    firstDueDate: first.value,
    dayOfMonth: day.value ?? undefined,
    categoryId: optionalText(form, "categoryId"),
    invoiceId: optionalText(form, "invoiceId") ?? undefined,
  });
}

export function parsePlanUpdate(form: FormData): Result<Update<UpdatePlanInput>> {
  const id = parseId(form);
  const fields = planFields(form);
  const day = integer(form, "dayOfMonth", "o dia do mês");
  if (!id.ok) return id;
  if (!fields.ok) return fields;
  if (!day.ok) return day;
  return ok({ id: id.value, changes: { ...fields.value, dayOfMonth: day.value, categoryId: changedCategory(form) } });
}
