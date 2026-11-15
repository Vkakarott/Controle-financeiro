import {
  addDays,
  addMonths,
  daysInMonth,
  formatIsoDate,
  parseIsoDate,
  type IsoDate,
  type YearMonth,
} from "./date";

export interface InvoicePeriod {
  start: IsoDate;
  end: IsoDate;
}

export const MIN_INVOICE_START_DAY = 1;
export const MAX_INVOICE_START_DAY = 28;

export function isValidInvoiceStartDay(day: number): boolean {
  return Number.isInteger(day) && day >= MIN_INVOICE_START_DAY && day <= MAX_INVOICE_START_DAY;
}

function assertStartDay(startDay: number): void {
  if (!isValidInvoiceStartDay(startDay)) {
    throw new RangeError(`Invoice start day must be between ${MIN_INVOICE_START_DAY} and ${MAX_INVOICE_START_DAY}`);
  }
}

function startOfKey(startDay: number, key: YearMonth): IsoDate {
  return formatIsoDate(key.year, key.month, startDay);
}

// An invoice is identified by the month in which it starts (start day 1: the calendar month itself).
export function invoicePeriod(startDay: number, key: YearMonth): InvoicePeriod {
  assertStartDay(startDay);
  const next = addMonths(key, 1);
  return { start: startOfKey(startDay, key), end: addDays(startOfKey(startDay, next), -1) };
}

export function invoiceKeyContaining(startDay: number, date: IsoDate): YearMonth {
  assertStartDay(startDay);
  const { year, month, day } = parseIsoDate(date);
  return day >= startDay ? { year, month } : addMonths({ year, month }, -1);
}

export function invoiceLabel(key: YearMonth): string {
  return `${String(key.year).padStart(4, "0")}-${String(key.month).padStart(2, "0")}`;
}

// Period that follows an existing one. It ends the day before the first occurrence of
// `startDay` in a LATER calendar month, so changing the start day never leaves a gap, never
// overlaps, and never produces two invoices starting in the same month.
export function periodAfter(previousEnd: IsoDate, startDay: number): InvoicePeriod {
  assertStartDay(startDay);
  const start = addDays(previousEnd, 1);
  const { year, month } = parseIsoDate(start);
  const nextKey = addMonths({ year, month }, 1);
  return { start, end: addDays(startOfKey(startDay, nextKey), -1) };
}

export function isDateInPeriod(period: InvoicePeriod, date: IsoDate): boolean {
  return date >= period.start && date <= period.end;
}

// The date inside the period that falls on the given day of month (clamped to short months).
export function dateInPeriod(period: InvoicePeriod, dayOfMonth: number): IsoDate | null {
  const first = parseIsoDate(period.start);
  const last = parseIsoDate(period.end);
  let cursor: YearMonth = { year: first.year, month: first.month };

  for (;;) {
    const day = Math.min(dayOfMonth, daysInMonth(cursor.year, cursor.month));
    const candidate = formatIsoDate(cursor.year, cursor.month, day);
    if (isDateInPeriod(period, candidate)) return candidate;
    if (cursor.year === last.year && cursor.month === last.month) return null;
    cursor = addMonths(cursor, 1);
  }
}
