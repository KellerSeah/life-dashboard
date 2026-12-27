import { describe, expect, it } from "vitest";
import {
  addDays,
  formatWeekRange,
  isISODate,
  relativeDayLabel,
  startOfWeek,
  todayInTimeZone,
  weekDays,
} from "./dates";

describe("dates", () => {
  it("validates ISO dates strictly", () => {
    expect(isISODate("2026-11-29")).toBe(true);
    expect(isISODate("2026-02-30")).toBe(false);
    expect(isISODate("2026-1-5")).toBe(false);
    expect(isISODate(null)).toBe(false);
  });

  it("adds days across month and year boundaries", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2024-03-01", -1)).toBe("2024-02-29");
  });

  it("finds Monday as the start of the week", () => {
    expect(startOfWeek("2026-11-29")).toBe("2026-11-23"); // Sunday
    expect(startOfWeek("2026-11-23")).toBe("2026-11-23"); // Monday
    expect(startOfWeek("2027-01-01")).toBe("2026-12-28"); // Friday
  });

  it("lists the seven days of a week", () => {
    const days = weekDays("2026-11-23");
    expect(days).toHaveLength(7);
    expect(days[6]).toBe("2026-11-29");
  });

  it("resolves today in a given timezone", () => {
    const instant = new Date("2026-11-29T20:00:00Z");
    expect(todayInTimeZone("Asia/Singapore", instant)).toBe("2026-11-30");
    expect(todayInTimeZone("America/New_York", instant)).toBe("2026-11-29");
    expect(todayInTimeZone("Not/AZone", instant)).toBe("2026-11-29");
  });

  it("formats week ranges", () => {
    expect(formatWeekRange("2026-11-23")).toBe("23 – 29 Nov 2026");
    expect(formatWeekRange("2026-11-30")).toBe("30 Nov – 6 Dec 2026");
    expect(formatWeekRange("2026-12-28")).toBe("28 Dec 2026 – 3 Jan 2027");
  });

  it("labels relative days", () => {
    expect(relativeDayLabel("2026-11-29", "2026-11-29")).toBe("Today");
    expect(relativeDayLabel("2026-11-30", "2026-11-29")).toBe("Tomorrow");
    expect(relativeDayLabel("2026-11-26", "2026-11-29")).toBe("3 days overdue");
    expect(relativeDayLabel("2026-12-02", "2026-11-29")).toBe("In 3 days");
  });
});
