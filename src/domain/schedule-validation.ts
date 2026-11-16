import type { IsoDate } from "./date";
import type { Cents } from "./money";
import { fail, ok, type Result } from "./result";
import { PRIORITIES, type Priority } from "./types";
import { checkDate, checkName, checkPositiveCents, error, firstError, type Check } from "./validation";

export interface TemplateInput {
  kind: "income" | "expense";
  name: string;
  amountCents: Cents;
  categoryId?: string | null;
  dayOfMonth: number;
  priority?: Priority;
  availableDaysBeforeDue?: number | null; // expenses only
  startDate?: IsoDate | null; // null = from the first invoice on
  months?: number | null; // null = forever; requires startDate
}

export interface PlanInput {
  description: string;
  amountCents: Cents; // per installment
  totalInstallments: number;
  categoryId?: string | null;
  dayOfMonth: number;
  priority?: Priority;
}

const isPositiveInt = (value: unknown): boolean => Number.isInteger(value) && (value as number) >= 1;

// Generous limits that keep every number far inside the database integer range.
export const MAX_INSTALLMENTS = 999;
export const MAX_TEMPLATE_MONTHS = 999;
export const MAX_RELEASE_DAYS = 365;

const withinLimit = (value: unknown, max: number): boolean => isPositiveInt(value) && (value as number) <= max;

function checkDayOfMonth(day: unknown): Check {
  return Number.isInteger(day) && (day as number) >= 1 && (day as number) <= 31
    ? null
    : error("invalid_day_of_month", "O dia do mês deve ser de 1 a 31.");
}

function checkPriority(priority: Priority): Check {
  return PRIORITIES.includes(priority) ? null : error("invalid_priority", "Prioridade inválida.");
}

function checkExpenseOnly(input: TemplateInput): Check {
  if (input.kind === "expense") return null;
  const hasExpenseFields = input.availableDaysBeforeDue != null || (input.priority ?? "none") !== "none";
  return hasExpenseFields ? error("expense_only_field", "Prioridade e liberação só valem para despesas.") : null;
}

function checkDaysBefore(days: number | null | undefined): Check {
  if (days == null) return null;
  return Number.isInteger(days) && days >= 0 && days <= MAX_RELEASE_DAYS ? null : error("invalid_available_days", `Dias de liberação: de 0 a ${MAX_RELEASE_DAYS}.`);
}

function checkSpan(startDate: IsoDate | null | undefined, months: number | null | undefined): Check {
  if (startDate != null) {
    const invalid = checkDate(startDate, "invalid_start_date", "Data de início");
    if (invalid) return invalid;
  }
  if (months == null) return null;
  if (!withinLimit(months, MAX_TEMPLATE_MONTHS)) return error("invalid_months", `A quantidade de meses deve ser de 1 a ${MAX_TEMPLATE_MONTHS}.`);
  return startDate == null ? error("months_requires_start", "Informe a data de início para limitar a quantidade de meses.") : null;
}

export function validateTemplateInput(input: TemplateInput): Result<Required<TemplateInput>> {
  const priority = input.priority ?? "none";
  const problem = firstError([
    input.kind === "income" || input.kind === "expense" ? null : error("invalid_kind", "Tipo inválido."),
    checkName(input.name),
    checkPositiveCents(input.amountCents),
    checkDayOfMonth(input.dayOfMonth),
    checkPriority(priority),
    checkExpenseOnly(input),
    checkDaysBefore(input.availableDaysBeforeDue),
    checkSpan(input.startDate, input.months),
  ]);
  if (problem) return fail(problem.code, problem.message);

  return ok({
    ...input,
    name: input.name.trim(),
    categoryId: input.categoryId ?? null,
    priority,
    availableDaysBeforeDue: input.availableDaysBeforeDue ?? null,
    startDate: input.startDate ?? null,
    months: input.months ?? null,
  });
}

export function validatePlanInput(input: PlanInput): Result<Required<PlanInput>> {
  const priority = input.priority ?? "none";
  const problem = firstError([
    checkName(input.description),
    checkPositiveCents(input.amountCents),
    withinLimit(input.totalInstallments, MAX_INSTALLMENTS) ? null : error("invalid_installments", `A quantidade de parcelas deve ser de 1 a ${MAX_INSTALLMENTS}.`),
    checkDayOfMonth(input.dayOfMonth),
    checkPriority(priority),
  ]);
  if (problem) return fail(problem.code, problem.message);

  return ok({ ...input, description: input.description.trim(), categoryId: input.categoryId ?? null, priority });
}

export function validateCategoryName(name: string): Result<string> {
  const problem = checkName(name);
  return problem ? fail(problem.code, problem.message) : ok(name.trim());
}
