import type { IsoDate } from "@/domain/date";
import type { Cents } from "@/domain/money";
import type { Result } from "@/domain/result";
import { collect, date, money } from "./fields";

export function parseOpeningBalance(form: FormData): Result<{ balanceCents: Cents; date: IsoDate }> {
  return collect({ balanceCents: money(form, "balance", "o saldo atual"), date: date(form, "date", "a data do saldo") });
}
