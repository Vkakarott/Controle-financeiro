import { describe, expect, it } from "vitest";
import { isIsoDate } from "@/domain/date";
import { today, todayIn } from "./clock";

describe("today", () => {
  it("uses the São Paulo calendar day, not UTC", () => {
    expect(today(new Date("2026-11-16T02:59:59Z"))).toBe("2026-11-15");
    expect(today(new Date("2026-11-16T03:00:00Z"))).toBe("2026-11-16");
  });

  it("handles year and month boundaries", () => {
    expect(today(new Date("2027-01-01T01:00:00Z"))).toBe("2026-12-31");
    expect(today(new Date("2026-03-01T02:00:00Z"))).toBe("2026-02-28");
  });

  it("returns a valid ISO date for the real clock", () => {
    expect(isIsoDate(today())).toBe(true);
  });
});

describe("todayIn", () => {
  it("works for any IANA zone", () => {
    const instant = new Date("2026-11-15T23:30:00Z");
    expect(todayIn("UTC", instant)).toBe("2026-11-15");
    expect(todayIn("Asia/Tokyo", instant)).toBe("2026-11-16");
  });
});
