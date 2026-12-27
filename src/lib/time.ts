import { addDays, type ISODate } from "@/lib/dates";

/**
 * Wall-clock ↔ instant conversion in an IANA timezone, using only Intl (no
 * timezone library). Timed calendar events are stored as instants; they are
 * entered and shown as a local date + "HH:MM" in the user's timezone.
 *
 * DST: a wall time that doesn't exist (spring-forward gap) resolves to the
 * equivalent instant just after the gap; an ambiguous one (fall-back
 * overlap) resolves to the earlier instant. Both are covered by tests.
 */

export type WallTime = { date: ISODate; time: string };

const partsCache = new Map<string, Intl.DateTimeFormat>();
function formatter(tz: string) {
  let f = partsCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    partsCache.set(tz, f);
  }
  return f;
}

/** Local wall-clock parts of an instant in `tz`. */
function wallParts(instant: Date, tz: string) {
  const p = Object.fromEntries(formatter(tz).formatToParts(instant).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, min: +p.minute, s: +p.second };
}

/** Offset of `tz` from UTC at `instant`, in minutes (e.g. Singapore = +480). */
export function offsetMinutes(instant: Date, tz: string): number {
  const w = wallParts(instant, tz);
  const asUtc = Date.UTC(w.y, w.m - 1, w.d, w.h, w.min, w.s);
  return Math.round((asUtc - Math.floor(instant.getTime() / 1000) * 1000) / 60000);
}

/** The instant at which the wall clock in `tz` reads `date` `time`. */
export function zonedToInstant(date: ISODate, time: string, tz: string): Date {
  const [y, mo, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  const naive = Date.UTC(y, mo - 1, d, h, mi);
  // Two passes settle the offset, including across DST transitions.
  const first = naive - offsetMinutes(new Date(naive), tz) * 60000;
  const second = naive - offsetMinutes(new Date(first), tz) * 60000;
  if (first === second) return new Date(first);
  // In a gap or overlap: prefer the earlier valid instant that maps back to (or past) the wall time.
  const candidates = [first, second].sort((a, b) => a - b);
  for (const c of candidates) {
    const w = instantToZoned(new Date(c), tz);
    if (w.date === date && w.time === time) return new Date(c);
  }
  return new Date(candidates[1]);
}

/** Local date and "HH:MM" of an instant in `tz`. */
export function instantToZoned(instant: Date, tz: string): WallTime {
  const w = wallParts(instant, tz);
  const pad = (n: number) => String(n).padStart(2, "0");
  return { date: `${w.y}-${pad(w.m)}-${pad(w.d)}`, time: `${pad(w.h)}:${pad(w.min)}` };
}

/** UTC instants bounding local days [from, to] inclusive in `tz` (for range queries). */
export function localDayRange(from: ISODate, to: ISODate, tz: string): { start: Date; end: Date } {
  return { start: zonedToInstant(from, "00:00", tz), end: zonedToInstant(addDays(to, 1), "00:00", tz) };
}

/** "09:30" style label of an instant in `tz` (24-hour, en-SG convention). */
export function formatTime(instant: Date, tz: string): string {
  return instantToZoned(instant, tz).time;
}

export function formatTimeRange(start: Date, end: Date, tz: string): string {
  const a = instantToZoned(start, tz);
  const b = instantToZoned(end, tz);
  return a.date === b.date ? `${a.time}–${b.time}` : `${a.time} → ${b.date.slice(5).replace("-", "/")} ${b.time}`;
}
