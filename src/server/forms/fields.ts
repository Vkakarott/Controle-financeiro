import { isIsoDate, type IsoDate } from "@/domain/date";
import { parseBRL, type Cents } from "@/domain/money";
import { fail, ok, type Result } from "@/domain/result";
import { PRIORITIES, type Priority } from "@/domain/types";

// Readers for FormData values. Each returns a Result with a message the owner can act on.
// "Optional" readers treat an empty field as null; the caller decides what null means.

function raw(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value.trim() : "";
}

export function text(form: FormData, name: string, label: string): Result<string> {
  const value = raw(form, name);
  return value === "" ? fail("required", `Informe ${label}.`) : ok(value);
}

export function optionalText(form: FormData, name: string): string | null {
  return raw(form, name) || null;
}

export function money(form: FormData, name: string, label: string): Result<Cents> {
  const value = raw(form, name);
  if (value === "") return fail("required", `Informe ${label}.`);
  const cents = parseBRL(value);
  if (cents.ok || cents.error.code === "amount_too_large") return cents;
  return fail("invalid_amount", `Valor inválido em ${label}.`);
}

export function optionalMoney(form: FormData, name: string, label: string): Result<Cents | null> {
  return raw(form, name) === "" ? ok(null) : money(form, name, label);
}

export function date(form: FormData, name: string, label: string): Result<IsoDate> {
  const value = raw(form, name);
  if (value === "") return fail("required", `Informe ${label}.`);
  return isIsoDate(value) ? ok(value) : fail("invalid_date", `Data inválida em ${label}.`);
}

export function optionalDate(form: FormData, name: string, label: string): Result<IsoDate | null> {
  return raw(form, name) === "" ? ok(null) : date(form, name, label);
}

export function integer(form: FormData, name: string, label: string): Result<number> {
  const value = raw(form, name);
  if (value === "") return fail("required", `Informe ${label}.`);
  return /^-?\d+$/.test(value) ? ok(Number(value)) : fail("invalid_number", `Número inválido em ${label}.`);
}

export function optionalInteger(form: FormData, name: string, label: string): Result<number | null> {
  return raw(form, name) === "" ? ok(null) : integer(form, name, label);
}

export function priority(form: FormData, name: string): Result<Priority> {
  const value = raw(form, name) || "none";
  return (PRIORITIES as readonly string[]).includes(value) ? ok(value as Priority) : fail("invalid_priority", "Prioridade inválida.");
}

export function checkbox(form: FormData, name: string): boolean {
  return form.get(name) === "on";
}

// Collects several readers and stops at the first failure.
export function collect<T extends Record<string, unknown>>(fields: { [K in keyof T]: Result<T[K]> }): Result<T> {
  const value = {} as T;
  for (const key of Object.keys(fields) as (keyof T)[]) {
    const field = fields[key];
    if (!field.ok) return field;
    value[key] = field.value;
  }
  return ok(value);
}
