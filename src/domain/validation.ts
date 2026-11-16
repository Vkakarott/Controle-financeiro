import { formatBrDate, isIsoDate, type IsoDate } from "./date";
import { AMOUNT_TOO_LARGE, isCents, isStorableCents, type Cents } from "./money";
import { fail, ok, type DomainError, type Result } from "./result";
import { PRIORITIES, type Expense, type Income, type Invoice, type Priority } from "./types";

export interface ExpenseInput {
  name: string;
  amountCents: Cents;
  categoryId?: string | null;
  availableFrom?: IsoDate | null;
  dueDate: IsoDate;
  priority?: Priority;
  invoiceId: string;
}

export interface IncomeInput {
  name: string;
  amountCents: Cents;
  categoryId?: string | null;
  expectedDate: IsoDate;
  invoiceId: string;
}

export type Check = DomainError | null;

export const error = (code: string, message: string): DomainError => ({ code, message });

export function checkName(name: string): Check {
  return name.trim() === "" ? error("name_required", "Informe um nome.") : null;
}

export function checkPositiveCents(value: unknown, code = "invalid_amount"): Check {
  if (!isCents(value) || value <= 0) return error(code, "O valor deve ser maior que zero.");
  return isStorableCents(value) ? null : error("amount_too_large", AMOUNT_TOO_LARGE);
}

export function checkDate(value: unknown, code: string, label: string): Check {
  return isIsoDate(value) ? null : error(code, `${label} inválida.`);
}

export function firstError(checks: Check[]): DomainError | null {
  return checks.find((check) => check !== null) ?? null;
}

function checkAvailability(availableFrom: IsoDate | null | undefined, dueDate: IsoDate): Check {
  if (availableFrom == null) return null;
  if (!isIsoDate(availableFrom)) return error("invalid_available_from", "Data de liberação inválida.");
  return isIsoDate(dueDate) && availableFrom > dueDate
    ? error("available_after_due", "A data de liberação não pode ser depois do vencimento.")
    : null;
}

export function validateExpenseInput(input: ExpenseInput): Result<Required<ExpenseInput>> {
  const priority = input.priority ?? "none";
  const problem = firstError([
    checkName(input.name),
    checkPositiveCents(input.amountCents),
    checkDate(input.dueDate, "invalid_due_date", "Data de vencimento"),
    checkAvailability(input.availableFrom, input.dueDate),
    PRIORITIES.includes(priority) ? null : error("invalid_priority", "Prioridade inválida."),
    input.invoiceId ? null : error("invoice_required", "Informe a fatura."),
  ]);
  if (problem) return fail(problem.code, problem.message);

  return ok({
    ...input,
    name: input.name.trim(),
    categoryId: input.categoryId ?? null,
    availableFrom: input.availableFrom ?? null,
    priority,
  });
}

export function validateIncomeInput(input: IncomeInput): Result<Required<IncomeInput>> {
  const problem = firstError([
    checkName(input.name),
    checkPositiveCents(input.amountCents),
    checkDate(input.expectedDate, "invalid_expected_date", "Data prevista"),
    input.invoiceId ? null : error("invoice_required", "Informe a fatura."),
  ]);
  if (problem) return fail(problem.code, problem.message);

  return ok({ ...input, name: input.name.trim(), categoryId: input.categoryId ?? null });
}

// Money that has not moved yet cannot be recorded as moved: the real balance counts it at once.
export function checkNotFuture(date: IsoDate, today: IsoDate, code: string, label: string): Check {
  return isIsoDate(date) && date > today ? error(code, `${label} não pode ser no futuro.`) : null;
}

export function validatePayment(expense: Expense, paidCents: Cents, paidAt: IsoDate, today: IsoDate): Result<true> {
  const problem = firstError([
    expense.status === "paid" ? error("already_paid", "Esta despesa já está paga.") : null,
    checkPositiveCents(paidCents, "invalid_paid_amount"),
    checkDate(paidAt, "invalid_paid_at", "Data do pagamento"),
    checkNotFuture(paidAt, today, "future_paid_at", "A data do pagamento"),
  ]);
  return problem ? fail(problem.code, problem.message) : ok(true);
}

export function validateReceipt(income: Income, receivedCents: Cents, receivedAt: IsoDate, today: IsoDate): Result<true> {
  const problem = firstError([
    income.status === "received" ? error("already_received", "Esta entrada já foi recebida.") : null,
    checkPositiveCents(receivedCents, "invalid_received_amount"),
    checkDate(receivedAt, "invalid_received_at", "Data do recebimento"),
    checkNotFuture(receivedAt, today, "future_received_at", "A data do recebimento"),
  ]);
  return problem ? fail(problem.code, problem.message) : ok(true);
}

// An expense that is not yet released can still be paid, but only on purpose: callers decide.
export function checkPayableToday(expense: Expense, today: IsoDate): Result<true> {
  if (expense.availableFrom !== null && expense.availableFrom > today) {
    return fail("not_yet_available", `Esta despesa só pode ser paga a partir de ${formatBrDate(expense.availableFrom)}.`);
  }
  return ok(true);
}

export function validateInvoices(invoices: readonly Invoice[]): Result<true> {
  const sorted = [...invoices].sort((a, b) => a.periodStart.localeCompare(b.periodStart));
  for (const [index, invoice] of sorted.entries()) {
    if (!isIsoDate(invoice.periodStart) || !isIsoDate(invoice.periodEnd) || invoice.periodStart > invoice.periodEnd) {
      return fail("invalid_invoice_period", "Período de fatura inválido.");
    }
    if (index > 0 && sorted[index - 1].periodEnd >= invoice.periodStart) {
      return fail("overlapping_invoices", "Faturas não podem se sobrepor.");
    }
  }
  return ok(true);
}

export interface GeneratedOrigin {
  invoiceId: string;
  templateId: string | null;
  installmentPlanId?: string | null;
}

// An entry created by a recurring template or an installment plan is tied to its invoice: the
// materialization checks "is this template/installment already in this invoice?". Moving it would
// make that check create it again (or collide with the next one), so it is refused. Its date can
// still change inside the same invoice; to move it, delete it and create a regular entry.
export function checkInvoiceMove(entry: GeneratedOrigin, targetInvoiceId: string | undefined): Result<true> {
  const moving = targetInvoiceId !== undefined && targetInvoiceId !== entry.invoiceId;
  const generated = entry.templateId !== null || (entry.installmentPlanId ?? null) !== null;
  return moving && generated
    ? fail("generated_entry_move", "Lançamento de recorrência ou parcelamento não pode mudar de fatura. Exclua e crie um avulso.")
    : ok(true);
}
