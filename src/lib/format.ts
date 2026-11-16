import type { IsoDate } from "@/domain/date";
import type { InvoiceStatus } from "@/domain/invoice-summary";
import { formatBRL, type Cents } from "@/domain/money";
import type { Priority } from "@/domain/types";

export const formatMoney = (cents: Cents): string => formatBRL(cents);

// "2026-11-15" -> "15/11/2026". No Date object: the value is a calendar day, not an instant.
export function formatDate(date: IsoDate): string {
  const [year, month, day] = date.split("-");
  return `${day}/${month}/${year}`;
}

export function formatPeriod(start: IsoDate, end: IsoDate): string {
  return `${formatDate(start)} a ${formatDate(end)}`;
}

// Cents as typed in a money field: "1234,56" (no thousands separator, easy to edit).
export function centsToInput(cents: Cents): string {
  const sign = cents < 0 ? "-" : "";
  const absolute = Math.abs(cents);
  return `${sign}${Math.trunc(absolute / 100)},${String(absolute % 100).padStart(2, "0")}`;
}

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

// An invoice is named after the month in which it starts: "novembro/2026".
export function invoiceName(periodStart: IsoDate): string {
  const [year, month] = periodStart.split("-");
  return `${MONTHS[Number(month) - 1]}/${year}`;
}

export const INVOICE_STATUS_LABEL: Record<InvoiceStatus, string> = {
  upcoming: "Futura",
  open: "Aberta",
  closed: "Fechada",
  settled: "Quitada",
};

export const PRIORITY_LABEL: Record<Priority, string> = {
  high: "Alta",
  normal: "Normal",
  low: "Baixa",
  none: "Sem prioridade",
};

export function daysLabel(days: number): string {
  if (days === 0) return "hoje";
  if (days === 1) return "amanhã";
  if (days === -1) return "ontem";
  return days > 0 ? `em ${days} dias` : `há ${-days} dias`;
}
