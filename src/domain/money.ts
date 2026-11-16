import { fail, ok, type Result } from "./result";

export type Cents = number;

const THOUSANDS_ONLY = /^\d{1,3}(\.\d{3})+$/;
const DOT_DECIMAL = /^\d+\.\d{1,2}$/;
const COMMA_DECIMAL = /^\d{1,3}(\.\d{3})*,\d{1,2}$|^\d+,\d{1,2}$/;
const PLAIN_INTEGER = /^\d+$/;

export function isCents(value: unknown): value is Cents {
  return typeof value === "number" && Number.isSafeInteger(value);
}

// Largest amount a money column holds (Postgres integer): R$ 21.474.836,47. Anything bigger is
// refused as input instead of failing deep inside the database.
export const MAX_AMOUNT_CENTS = 2_147_483_647;
export const AMOUNT_TOO_LARGE = "Valor alto demais: o máximo é R$ 21.474.836,47.";

export function isStorableCents(value: unknown): value is Cents {
  return isCents(value) && Math.abs(value) <= MAX_AMOUNT_CENTS;
}

export function sumCents(values: readonly Cents[]): Cents {
  const total = values.reduce((sum, value) => sum + value, 0);
  if (!Number.isSafeInteger(total)) throw new RangeError("Sum of cents is not a safe integer");
  return total;
}

function toCents(reais: string, centsPart: string): Cents {
  return Number(reais) * 100 + Number(centsPart.padEnd(2, "0"));
}

function parseUnsigned(text: string): Cents | null {
  if (COMMA_DECIMAL.test(text)) {
    const [reais, centsPart] = text.replaceAll(".", "").split(",");
    return toCents(reais, centsPart);
  }
  if (THOUSANDS_ONLY.test(text)) return toCents(text.replaceAll(".", ""), "");
  if (DOT_DECIMAL.test(text)) {
    const [reais, centsPart] = text.split(".");
    return toCents(reais, centsPart);
  }
  return PLAIN_INTEGER.test(text) ? toCents(text, "") : null;
}

// Accepts "1.234,56", "1234,56", "R$ 12,5", "1.234" (= 1234 reais), "12.50", "-R$ 3,00".
export function parseBRL(input: string): Result<Cents> {
  const compact = input.replace(/R\$/gi, "").replace(/\s/g, "");
  const negative = compact.startsWith("-");
  const cents = parseUnsigned(negative ? compact.slice(1) : compact);

  if (cents === null || !Number.isSafeInteger(cents)) {
    return fail("invalid_amount", `Valor inválido: "${input}".`);
  }
  if (cents > MAX_AMOUNT_CENTS) return fail("amount_too_large", AMOUNT_TOO_LARGE);
  return ok(negative ? -cents : cents);
}

function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

export function formatBRL(cents: Cents): string {
  const absolute = Math.abs(cents);
  const reais = groupThousands(String(Math.trunc(absolute / 100)));
  const centsPart = String(absolute % 100).padStart(2, "0");
  return `${cents < 0 ? "-" : ""}R$ ${reais},${centsPart}`;
}
