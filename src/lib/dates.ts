/**
 * Calendar-day helpers that work on "YYYY-MM-DD" strings.
 *
 * Days are modelled as UTC midnights so arithmetic never drifts with the
 * server's local timezone or daylight-saving changes. "Today" is resolved in
 * the user's own timezone (stored in their settings).
 */

export type ISODate = string;

const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isISODate(value: unknown): value is ISODate {
  if (typeof value !== "string" || !ISO_RE.test(value)) return false;
  const d = parseISODate(value);
  return !Number.isNaN(d.getTime()) && toISODate(d) === value;
}

export function parseISODate(value: ISODate): Date {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function toISODate(date: Date): ISODate {
  return date.toISOString().slice(0, 10);
}

export function addDays(value: ISODate, days: number): ISODate {
  const d = parseISODate(value);
  d.setUTCDate(d.getUTCDate() + days);
  return toISODate(d);
}

/** The current calendar date in an IANA timezone. */
export function todayInTimeZone(timeZone: string, now: Date = new Date()): ISODate {
  try {
    // en-CA formats as YYYY-MM-DD.
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  } catch {
    return toISODate(now);
  }
}

/** Monday of the week containing `value` (weeks run Monday → Sunday). */
export function startOfWeek(value: ISODate): ISODate {
  const dow = parseISODate(value).getUTCDay(); // 0 = Sunday
  return addDays(value, -((dow + 6) % 7));
}

export function weekDays(weekStart: ISODate): ISODate[] {
  return Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
}

export function daysBetween(from: ISODate, to: ISODate): number {
  return Math.round((parseISODate(to).getTime() - parseISODate(from).getTime()) / 86_400_000);
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const fmt = (opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-GB", { ...opts, timeZone: "UTC" });

const weekdayLong = fmt({ weekday: "long" });
const weekdayShort = fmt({ weekday: "short" });
const dayMonth = fmt({ day: "numeric", month: "short" });
const dayMonthYear = fmt({ day: "numeric", month: "short", year: "numeric" });
const fullDate = fmt({ weekday: "long", day: "numeric", month: "long", year: "numeric" });

export const formatWeekday = (d: ISODate) => weekdayLong.format(parseISODate(d));
export const formatWeekdayShort = (d: ISODate) => weekdayShort.format(parseISODate(d));
export const formatDayMonth = (d: ISODate) => dayMonth.format(parseISODate(d));
export const formatDayMonthYear = (d: ISODate) => dayMonthYear.format(parseISODate(d));
export const formatFullDate = (d: ISODate) => fullDate.format(parseISODate(d));

/** "24 – 30 Nov 2026", "29 Dec 2025 – 4 Jan 2026" */
export function formatWeekRange(weekStart: ISODate): string {
  const end = addDays(weekStart, 6);
  const s = parseISODate(weekStart);
  const e = parseISODate(end);
  if (s.getUTCFullYear() !== e.getUTCFullYear()) {
    return `${formatDayMonthYear(weekStart)} – ${formatDayMonthYear(end)}`;
  }
  if (s.getUTCMonth() !== e.getUTCMonth()) {
    return `${formatDayMonth(weekStart)} – ${formatDayMonthYear(end)}`;
  }
  return `${s.getUTCDate()} – ${formatDayMonthYear(end)}`;
}

/** Human label for a deadline relative to today: "Today", "Tomorrow", "In 3 days", "2 days overdue". */
export function relativeDayLabel(target: ISODate, today: ISODate): string {
  const diff = daysBetween(today, target);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  if (diff < 0) return `${-diff} days overdue`;
  if (diff < 7) return `In ${diff} days`;
  return formatDayMonth(target);
}
