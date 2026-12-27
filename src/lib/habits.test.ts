import { describe, expect, it } from "vitest";
import { describeSchedule, habitStats, isScheduled, weekdayBit, withScheduleChange } from "./habits";

// 2026-11-23 is a Monday.
describe("habit schedules", () => {
  it("maps weekdays to bits (Mon = 1 … Sun = 64)", () => {
    expect(weekdayBit("2026-11-23")).toBe(1);
    expect(weekdayBit("2026-11-29")).toBe(64);
  });

  it("judges each date by the schedule in effect then", () => {
    const history = withScheduleChange([{ from: "2026-11-01", days: 127 }], 1, "2026-11-24"); // daily → Mondays only
    expect(isScheduled(history, "2026-11-22")).toBe(true); // Sunday under the old schedule
    expect(isScheduled(history, "2026-11-29")).toBe(false); // Sunday under the new one
    expect(isScheduled(history, "2026-10-31")).toBe(false); // before the habit existed
  });

  it("replaces a same-day schedule change instead of piling them up", () => {
    let h = withScheduleChange([{ from: "2026-11-01", days: 127 }], 1, "2026-11-24");
    h = withScheduleChange(h, 3, "2026-11-24");
    expect(h).toEqual([{ from: "2026-11-01", days: 127 }, { from: "2026-11-24", days: 3 }]);
    expect(withScheduleChange(h, 3, "2026-11-25")).toEqual(h); // no-op
  });

  it("describes schedules", () => {
    expect(describeSchedule(127)).toBe("Every day");
    expect(describeSchedule(31)).toBe("Weekdays");
    expect(describeSchedule(1 | 4 | 16)).toBe("Mon, Wed, Fri");
  });
});

describe("habit stats", () => {
  const daily = [{ from: "2026-11-01", days: 127 }];

  it("keeps a streak alive while today isn't done yet", () => {
    const s = habitStats(daily, new Set(["2026-11-27", "2026-11-28"]), "2026-11-29");
    expect(s.streak).toBe(2);
  });

  it("breaks a streak on a missed scheduled day", () => {
    const s = habitStats(daily, new Set(["2026-11-29", "2026-11-27"]), "2026-11-29");
    expect(s.streak).toBe(1);
  });

  it("skips unscheduled days in streaks and rates", () => {
    const mwf = [{ from: "2026-11-01", days: 1 | 4 | 16 }];
    // Mon 23, Wed 25, Fri 27 done; today Sun 29.
    const s = habitStats(mwf, new Set(["2026-11-23", "2026-11-25", "2026-11-27"]), "2026-11-29", 7);
    expect(s.streak).toBe(3);
    expect(s.rate).toBe(100);
  });

  it("computes a completion rate from actual check-ins, never before the habit started", () => {
    const fresh = [{ from: "2026-11-27", days: 127 }];
    const s = habitStats(fresh, new Set(["2026-11-27"]), "2026-11-29", 28);
    expect(s.scheduled).toBe(2); // 27, 28 (today not done yet → not counted)
    expect(s.done).toBe(1);
    expect(s.rate).toBe(50);
  });

  it("returns no rate when nothing was scheduled", () => {
    expect(habitStats([{ from: "2026-11-29", days: 127 }], new Set(), "2026-11-29").rate).toBeNull();
  });
});
