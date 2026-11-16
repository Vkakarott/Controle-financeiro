import type { IsoDate } from "@/domain/date";
import type { Cents } from "@/domain/money";
import { ok, type Result } from "@/domain/result";
import type { CreateExpenseInput, PayExpenseInput, UpdateExpenseInput } from "@/server/services/expenses";
import type { CreateIncomeInput, ReceiveIncomeInput, UpdateIncomeInput } from "@/server/services/incomes";
import { checkbox, collect, date, money, optionalDate, optionalMoney, optionalText, priority, text } from "./fields";

export interface Update<C> {
  id: string;
  changes: C;
}

const orUndefined = <T>(value: T | null): T | undefined => value ?? undefined;

// The category is only sent when it changed, so an entry whose category was deleted later can
// still be edited (the service only checks a category that is being set).
export function changedCategory(form: FormData): string | null | undefined {
  const chosen = optionalText(form, "categoryId");
  return chosen === optionalText(form, "originalCategoryId") ? undefined : chosen;
}

// Same idea for the invoice: staying in the same invoice is not a move.
function changedInvoice(form: FormData): string | undefined {
  const chosen = optionalText(form, "invoiceId");
  return chosen === null || chosen === optionalText(form, "originalInvoiceId") ? undefined : chosen;
}

export function parseId(form: FormData): Result<string> {
  return text(form, "id", "o item");
}

function expenseFields(form: FormData) {
  return collect({
    name: text(form, "name", "o nome"),
    amountCents: money(form, "amount", "o valor"),
    dueDate: date(form, "dueDate", "o vencimento"),
    availableFrom: optionalDate(form, "availableFrom", "a liberação"),
    priority: priority(form, "priority"),
  });
}

export function parseExpenseCreate(form: FormData): Result<CreateExpenseInput> {
  const fields = expenseFields(form);
  if (!fields.ok) return fields;
  return ok({ ...fields.value, categoryId: optionalText(form, "categoryId"), invoiceId: orUndefined(optionalText(form, "invoiceId")) });
}

export function parseExpenseUpdate(form: FormData): Result<Update<UpdateExpenseInput>> {
  const id = parseId(form);
  const fields = expenseFields(form);
  if (!id.ok) return id;
  if (!fields.ok) return fields;
  return ok({ id: id.value, changes: { ...fields.value, categoryId: changedCategory(form), invoiceId: changedInvoice(form) } });
}

export function parsePayment(form: FormData): Result<PayExpenseInput> {
  const fields = collect<{ expenseId: string; paidAt: IsoDate; paidCents: Cents | null }>({
    expenseId: parseId(form),
    paidAt: date(form, "paidAt", "a data do pagamento"),
    paidCents: optionalMoney(form, "paidAmount", "o valor pago"),
  });
  if (!fields.ok) return fields;
  return ok({ ...fields.value, paidCents: orUndefined(fields.value.paidCents), force: checkbox(form, "force") });
}

function incomeFields(form: FormData) {
  return collect({
    name: text(form, "name", "o nome"),
    amountCents: money(form, "amount", "o valor"),
    expectedDate: date(form, "expectedDate", "a data prevista"),
  });
}

export function parseIncomeCreate(form: FormData): Result<CreateIncomeInput> {
  const fields = incomeFields(form);
  if (!fields.ok) return fields;
  return ok({ ...fields.value, categoryId: optionalText(form, "categoryId"), invoiceId: orUndefined(optionalText(form, "invoiceId")) });
}

export function parseIncomeUpdate(form: FormData): Result<Update<UpdateIncomeInput>> {
  const id = parseId(form);
  const fields = incomeFields(form);
  if (!id.ok) return id;
  if (!fields.ok) return fields;
  return ok({ id: id.value, changes: { ...fields.value, categoryId: changedCategory(form), invoiceId: changedInvoice(form) } });
}

export function parseReceipt(form: FormData): Result<ReceiveIncomeInput> {
  const fields = collect<{ incomeId: string; receivedAt: IsoDate; receivedCents: Cents | null }>({
    incomeId: parseId(form),
    receivedAt: date(form, "receivedAt", "a data do recebimento"),
    receivedCents: optionalMoney(form, "receivedAmount", "o valor recebido"),
  });
  if (!fields.ok) return fields;
  return ok({ ...fields.value, receivedCents: orUndefined(fields.value.receivedCents) });
}
