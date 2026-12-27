import { addDays, daysBetween, parseISODate, type ISODate } from "@/lib/dates";
import type { HabitSchedulePeriod } from "@/lib/db/schema";

/**
 * Habit schedules and history, computed only from stored check-ins.
 *
 * A schedule is a weekday bitmask: Mon = 1, Tue = 2, … Sun = 64 (127 = daily).
 * `schedule_history` keeps every schedule the habit has had, so a past date
 * is judged by the schedule in effect on that date: changing a schedule never
 * rewrites history. Check-ins on unscheduled days still count as done (extra
 * effort is never penalised) but unscheduled days are never "missed".
 */

export const WEEKDAYS = [
  { bit: 1, short: "Mon", label: "Monday" },
  { bit: 2, short: "Tue", label: "Tuesday" },
  { bit: 4, short: "Wed", label: "Wednesday" },
  { bit: 8, short: "Thu", label: "Thursday" },
  { bit: 16, short: "Fri", label: "Friday" },
  { bit: 32, short: "Sat", label: "Saturday" },
  { bit: 64, short: "Sun", label: "Sunday" },
] as const;

export const EVERY_DAY = 127;

/** Bit for a date's weekday (Mon = 1 … Sun = 64). */
export function weekdayBit(date: ISODate): number {
  const dow = parseISODate(date).getUTCDay(); // 0 = Sunday
  return 1 << ((dow + 6) % 7);
}

export function scheduleOn(history: HabitSchedulePeriod[], date: ISODate): number {
  let current = 0;
  for (const p of history) if (p.from <= date) current = p.days;
  return current;
}

export const isScheduled = (history: HabitSchedulePeriod[], date: ISODate) => (scheduleOn(history, date) & weekdayBit(date)) !== 0;

export function describeSchedule(days: number): string {
  if (days === EVERY_DAY) return "Every day";
  if (days === 31) return "Weekdays";
  if (days === 96) return "Weekends";
  const picked = WEEKDAYS.filter((w) => days & w.bit).map((w) => w.short);
  return picked.length ? picked.join(", ") : "No days";
}

export const daysPerWeek = (days: number) => WEEKDAYS.filter((w) => days & w.bit).length;

/** Appends a schedule change effective `from` (replacing a change already made that day). */
export function withScheduleChange(history: HabitSchedulePeriod[], days: number, from: ISODate): HabitSchedulePeriod[] {
  const kept = history.filter((p) => p.from < from);
  if (kept.length && kept[kept.length - 1].days === days) return kept;
  return [...kept, { from, days }];
}

export type HabitStats = {
  /** Consecutive scheduled days completed, ending today (or yesterday if today isn't done yet). */
  streak: number;
  /** Completed scheduled days / scheduled days, over the window (0–100), or null if none scheduled. */
  rate: number | null;
  scheduled: number;
  done: number;
};

/**
 * Stats over the last `windowDays` days up to `today`, never before the
 * habit's first schedule. `checkins` is a set of ISO dates.
 */
export function habitStats(history: HabitSchedulePeriod[], checkins: Set<string>, today: ISODate, windowDays = 28): HabitStats {
  const start = history[0]?.from ?? today;
  let scheduled = 0;
  let done = 0;
  for (let i = 0; i < windowDays; i++) {
    const d = addDays(today, -i);
    if (d < start) break;
    if (!isScheduled(history, d)) continue;
    // Today only counts once it's done (the day isn't over).
    if (d === today && !checkins.has(d)) continue;
    scheduled++;
    if (checkins.has(d)) done++;
  }

  let streak = 0;
  for (let i = 0; i < 3660; i++) {
    const d = addDays(today, -i);
    if (d < start) break;
    if (!isScheduled(history, d)) continue;
    if (checkins.has(d)) streak++;
    else if (d === today) continue; // not done yet today: streak still alive
    else break;
  }
  return { streak, rate: scheduled ? Math.round((done / scheduled) * 100) : null, scheduled, done };
}

/** Days from `from` to `to` inclusive, oldest first (bounded). */
export function dayRange(from: ISODate, to: ISODate): ISODate[] {
  const n = Math.min(Math.max(daysBetween(from, to) + 1, 0), 400);
  return Array.from({ length: n }, (_, i) => addDays(from, i));
}

/** Icons a habit can use (stable ids → Lucide icons in the UI). */
export const HABIT_ICONS = [
  "repeat", "dumbbell", "book-open", "camera", "clapperboard", "pen-line", "brain", "moon",
  "droplet", "footprints", "music", "palette", "code", "sun", "heart", "leaf",
] as const;
export type HabitIcon = (typeof HABIT_ICONS)[number];

/** Habit colours reuse the accent presets (by id); see src/lib/appearance.ts. */
export const HABIT_COLORS = ["neutral", "ocean", "forest", "lavender", "sunset", "rose"] as const;
