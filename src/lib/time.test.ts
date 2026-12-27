import { describe, expect, it } from "vitest";
import { instantToZoned, localDayRange, offsetMinutes, zonedToInstant } from "./time";

describe("timezone conversion", () => {
  it("round-trips Singapore wall times (no DST)", () => {
    const i = zonedToInstant("2026-11-29", "09:30", "Asia/Singapore");
    expect(i.toISOString()).toBe("2026-11-29T01:30:00.000Z");
    expect(instantToZoned(i, "Asia/Singapore")).toEqual({ date: "2026-11-29", time: "09:30" });
    expect(offsetMinutes(i, "Asia/Singapore")).toBe(480);
  });

  it("handles dates that cross midnight UTC", () => {
    const i = zonedToInstant("2026-12-01", "07:00", "Asia/Singapore");
    expect(i.toISOString()).toBe("2026-11-30T23:00:00.000Z");
  });

  it("handles the spring-forward gap (02:30 doesn't exist in New York on 8 Mar 2026)", () => {
    const i = zonedToInstant("2026-03-08", "02:30", "America/New_York");
    // Resolves to the instant just after the gap, 03:30 EDT.
    expect(instantToZoned(i, "America/New_York")).toEqual({ date: "2026-03-08", time: "03:30" });
    // Normal times either side are exact.
    expect(instantToZoned(zonedToInstant("2026-03-08", "01:30", "America/New_York"), "America/New_York").time).toBe("01:30");
    expect(instantToZoned(zonedToInstant("2026-03-08", "03:30", "America/New_York"), "America/New_York").time).toBe("03:30");
  });

  it("handles the fall-back overlap (01:30 happens twice in New York on 1 Nov 2026)", () => {
    const i = zonedToInstant("2026-11-01", "01:30", "America/New_York");
    expect(instantToZoned(i, "America/New_York")).toEqual({ date: "2026-11-01", time: "01:30" });
    expect(i.toISOString()).toBe("2026-11-01T05:30:00.000Z"); // the earlier (EDT) one
  });

  it("gives a 23-hour day across spring-forward and 24 hours in Singapore", () => {
    const ny = localDayRange("2026-03-08", "2026-03-08", "America/New_York");
    expect((ny.end.getTime() - ny.start.getTime()) / 3_600_000).toBe(23);
    const sg = localDayRange("2026-03-08", "2026-03-08", "Asia/Singapore");
    expect((sg.end.getTime() - sg.start.getTime()) / 3_600_000).toBe(24);
  });

  it("handles half-hour and southern-hemisphere zones", () => {
    expect(zonedToInstant("2026-06-01", "12:00", "Asia/Kolkata").toISOString()).toBe("2026-06-01T06:30:00.000Z");
    expect(instantToZoned(zonedToInstant("2026-10-04", "02:30", "Australia/Sydney"), "Australia/Sydney").time).toBe("03:30");
  });
});
