import type { IsoDate } from "@/domain/date";

// The owner lives in São Paulo: "today" is the calendar day there, whatever the server's zone is.
export const APP_TIME_ZONE = "America/Sao_Paulo";

// en-CA formats dates as YYYY-MM-DD; formatToParts avoids depending on that layout.
export function todayIn(timeZone: string, now: Date = new Date()): IsoDate {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const part = (type: "year" | "month" | "day"): string => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

// The single entry point for the server to read the clock; the domain always receives the result.
export function today(now: Date = new Date()): IsoDate {
  return todayIn(APP_TIME_ZONE, now);
}
