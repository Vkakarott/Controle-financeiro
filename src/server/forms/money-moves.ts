import type { IsoDate } from "@/domain/date";
import type { Cents } from "@/domain/money";
import { ok, type Result } from "@/domain/result";
import { collect, date, money, optionalText, text } from "./fields";

export function parseReservation(form: FormData): Result<{ expenseId: string; amountCents: Cents }> {
  return collect({ expenseId: text(form, "id", "a despesa"), amountCents: money(form, "amount", "o valor a reservar") });
}

export function parseAdjustment(form: FormData): Result<{ targetCents: Cents; date: IsoDate; reason?: string }> {
  const fields = collect({ targetCents: money(form, "target", "o saldo real"), date: date(form, "date", "a data") });
  if (!fields.ok) return fields;
  const reason = optionalText(form, "reason");
  return ok(reason ? { ...fields.value, reason } : fields.value);
}
