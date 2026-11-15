import { describe, expect, it } from "vitest";
import { addDays, addMonths, daysInMonth, diffInDays, isIsoDate } from "./date";
import {
  dateInPeriod,
  invoiceKeyContaining,
  invoiceLabel,
  invoicePeriod,
  isValidInvoiceStartDay,
  periodAfter,
} from "./invoice-period";

describe("date helpers", () => {
  it("knows month lengths, including leap years", () => {
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(2026, 11)).toBe(30);
  });

  it("validates ISO dates strictly", () => {
    expect(isIsoDate("2026-02-28")).toBe(true);
    expect(isIsoDate("2026-02-29")).toBe(false);
    expect(isIsoDate("2026-13-01")).toBe(false);
    expect(isIsoDate("2026-1-01")).toBe(false);
    expect(isIsoDate(20260101)).toBe(false);
  });

  it("adds days and months across boundaries", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
    expect(addMonths({ year: 2026, month: 12 }, 1)).toEqual({ year: 2027, month: 1 });
    expect(addMonths({ year: 2026, month: 1 }, -1)).toEqual({ year: 2025, month: 12 });
    expect(addMonths({ year: 2026, month: 5 }, 24)).toEqual({ year: 2028, month: 5 });
  });

  it("counts the days between dates", () => {
    expect(diffInDays("2026-11-30", "2026-12-05")).toBe(5);
    expect(diffInDays("2026-12-05", "2026-11-30")).toBe(-5);
  });
});

describe("invoicePeriod", () => {
  it.each([
    [1, { year: 2026, month: 11 }, "2026-11-01", "2026-11-30"],
    [1, { year: 2026, month: 12 }, "2026-12-01", "2026-12-31"],
    [1, { year: 2026, month: 2 }, "2026-02-01", "2026-02-28"],
    [1, { year: 2028, month: 2 }, "2028-02-01", "2028-02-29"],
    [15, { year: 2026, month: 11 }, "2026-11-15", "2026-12-14"],
    [15, { year: 2026, month: 12 }, "2026-12-15", "2027-01-14"],
    [28, { year: 2026, month: 1 }, "2026-01-28", "2026-02-27"],
  ])("start day %i, key %j -> %s..%s", (startDay, key, start, end) => {
    expect(invoicePeriod(startDay, key)).toEqual({ start, end });
  });

  it("rejects start days outside 1..28", () => {
    expect(() => invoicePeriod(0, { year: 2026, month: 1 })).toThrow(RangeError);
    expect(() => invoicePeriod(29, { year: 2026, month: 1 })).toThrow(RangeError);
    expect(isValidInvoiceStartDay(28)).toBe(true);
    expect(isValidInvoiceStartDay(1.5)).toBe(false);
  });

  it("tiles the calendar: each period starts the day after the previous one ends", () => {
    for (const startDay of [1, 10, 28]) {
      let key = { year: 2026, month: 1 };
      let previousEnd = invoicePeriod(startDay, key).end;
      for (let i = 0; i < 30; i++) {
        key = addMonths(key, 1);
        const period = invoicePeriod(startDay, key);
        expect(period.start).toBe(addDays(previousEnd, 1));
        previousEnd = period.end;
      }
    }
  });
});

describe("invoiceKeyContaining", () => {
  it.each([
    [1, "2026-11-01", { year: 2026, month: 11 }],
    [1, "2026-11-30", { year: 2026, month: 11 }],
    [15, "2026-11-14", { year: 2026, month: 10 }],
    [15, "2026-11-15", { year: 2026, month: 11 }],
    [15, "2026-01-10", { year: 2025, month: 12 }],
    [28, "2026-03-27", { year: 2026, month: 2 }],
  ])("start day %i, %s", (startDay, date, key) => {
    expect(invoiceKeyContaining(startDay, date)).toEqual(key);
  });

  it("is consistent with invoicePeriod for every day of a leap year", () => {
    for (const startDay of [1, 15, 28]) {
      for (let offset = 0; offset < 366; offset++) {
        const date = addDays("2028-01-01", offset);
        const period = invoicePeriod(startDay, invoiceKeyContaining(startDay, date));
        expect(date >= period.start && date <= period.end).toBe(true);
      }
    }
  });

  it("labels an invoice by its start month", () => {
    expect(invoiceLabel({ year: 2026, month: 7 })).toBe("2026-07");
  });
});

describe("periodAfter", () => {
  it("continues a calendar-month rule", () => {
    expect(periodAfter("2026-11-30", 1)).toEqual({ start: "2026-12-01", end: "2026-12-31" });
  });

  it("absorbs the transition when the start day changes from 1 to 15", () => {
    expect(periodAfter("2026-11-30", 15)).toEqual({ start: "2026-12-01", end: "2027-01-14" });
    expect(periodAfter("2027-01-14", 15)).toEqual({ start: "2027-01-15", end: "2027-02-14" });
  });

  it("creates a short period when the start day changes from 15 to 1", () => {
    expect(periodAfter("2026-12-14", 1)).toEqual({ start: "2026-12-15", end: "2026-12-31" });
  });

  it("never produces two periods starting in the same month", () => {
    const starts = new Set<string>();
    let end = "2026-11-30";
    for (const startDay of [15, 15, 1, 1, 20, 20, 1]) {
      const period = periodAfter(end, startDay);
      const month = period.start.slice(0, 7);
      expect(starts.has(month)).toBe(false);
      starts.add(month);
      end = period.end;
    }
  });
});

describe("dateInPeriod", () => {
  it("finds the day inside a calendar-month period, clamping short months", () => {
    expect(dateInPeriod({ start: "2026-02-01", end: "2026-02-28" }, 31)).toBe("2026-02-28");
    expect(dateInPeriod({ start: "2026-11-01", end: "2026-11-30" }, 5)).toBe("2026-11-05");
  });

  it("finds the day in either month of a period that spans two months", () => {
    const period = { start: "2026-11-15", end: "2026-12-14" };
    expect(dateInPeriod(period, 20)).toBe("2026-11-20");
    expect(dateInPeriod(period, 5)).toBe("2026-12-05");
    expect(dateInPeriod(period, 31)).toBe("2026-11-30");
  });

  it("returns null when the day does not occur in a short period", () => {
    expect(dateInPeriod({ start: "2026-12-15", end: "2026-12-31" }, 5)).toBeNull();
  });
});
