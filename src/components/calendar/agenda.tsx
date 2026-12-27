"use client";

import * as React from "react";
import { CalendarClock, MapPin } from "lucide-react";
import type { CalendarEvent, Task } from "@/lib/db/schema";
import { addDays, formatDayMonth, formatWeekday, relativeDayLabel, type ISODate } from "@/lib/dates";
import { formatTimeRange, instantToZoned } from "@/lib/time";
import { cn } from "@/lib/utils";

/** Local days an event touches (end exclusive for timed events ending exactly at midnight). */
export function eventDays(e: CalendarEvent, tz: string): { first: ISODate; last: ISODate } {
  if (e.allDay) return { first: e.startDate!, last: e.endDate! };
  const s = instantToZoned(new Date(e.startsAt!), tz);
  const end = instantToZoned(new Date(e.endsAt!), tz);
  const last = end.time === "00:00" && end.date > s.date ? addDays(end.date, -1) : end.date;
  return { first: s.date, last };
}

export const occursOn = (e: CalendarEvent, day: ISODate, tz: string) => {
  const { first, last } = eventDays(e, tz);
  return first <= day && day <= last;
};

/** Sort key: all-day first, then by start. */
export const eventSortKey = (e: CalendarEvent) => (e.allDay ? `0${e.startDate}` : `1${new Date(e.startsAt!).toISOString()}`);

export function EventChip({
  event,
  timezone,
  day,
  onClick,
  compact,
}: {
  event: CalendarEvent;
  timezone: string;
  day?: ISODate;
  onClick?: () => void;
  compact?: boolean;
}) {
  const label = event.allDay
    ? "All day"
    : (() => {
        const s = instantToZoned(new Date(event.startsAt!), timezone);
        const e = instantToZoned(new Date(event.endsAt!), timezone);
        if (day && s.date < day && e.date > day) return "All day";
        if (day && s.date < day) return `Until ${e.time}`;
        if (day && e.date > day) return `${s.time} →`;
        return formatTimeRange(new Date(event.startsAt!), new Date(event.endsAt!), timezone);
      })();
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full min-w-0 items-start gap-2 rounded-md border-l-2 border-accent bg-accent-soft/60 px-2 text-left transition-colors hover:bg-accent-soft",
        compact ? "min-h-6 py-0.5 text-[11px]" : "py-1.5 text-[13px]",
      )}
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{event.title}</span>
        {!compact && (
          <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            <span className="tabular">{label}</span>
            {event.location && (
              <span className="flex min-w-0 items-center gap-0.5 truncate">
                <MapPin className="size-3 shrink-0" />
                {event.location}
              </span>
            )}
          </span>
        )}
      </span>
      {compact && <span className="shrink-0 tabular text-muted-foreground">{event.allDay ? "" : label.split("–")[0]}</span>}
    </button>
  );
}

/** A task's due date shown on the calendar: visually distinct from events, never copied into them. */
export function DueChip({ task, onClick, compact }: { task: Task; onClick?: () => void; compact?: boolean }) {
  const done = !!task.completedAt;
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full min-w-0 items-center gap-1.5 rounded-md border border-dashed border-input/70 px-2 text-left transition-colors hover:bg-muted",
        compact ? "min-h-6 py-0.5 text-[11px]" : "py-1.5 text-[13px]",
      )}
      title={`Task due${task.dueTime ? ` at ${task.dueTime}` : ""}`}
    >
      <CalendarClock className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      <span className={cn("min-w-0 flex-1 truncate", done && "text-muted-foreground line-through")}>
        <span className="sr-only">Task due: </span>
        {task.title}
      </span>
      {task.dueTime && <span className="shrink-0 tabular text-muted-foreground">{task.dueTime}</span>}
    </button>
  );
}

export function AgendaList({
  from,
  days,
  today,
  timezone,
  events,
  dueTasks,
  onEvent,
  onTask,
  hideEmptyDays,
  emptyLabel = "Nothing scheduled",
}: {
  from: ISODate;
  days: number;
  today: ISODate;
  timezone: string;
  events: CalendarEvent[];
  dueTasks: Task[];
  onEvent?: (e: CalendarEvent) => void;
  onTask?: (t: Task) => void;
  hideEmptyDays?: boolean;
  emptyLabel?: string;
}) {
  const list = Array.from({ length: days }, (_, i) => addDays(from, i)).map((d) => ({
    day: d,
    events: events.filter((e) => occursOn(e, d, timezone)).sort((a, b) => eventSortKey(a).localeCompare(eventSortKey(b))),
    tasks: dueTasks.filter((t) => t.deadline === d).sort((a, b) => (a.dueTime ?? "99").localeCompare(b.dueTime ?? "99")),
  }));
  const shown = hideEmptyDays ? list.filter((d) => d.events.length || d.tasks.length) : list;
  if (!shown.length) return <p className="px-1 py-6 text-center text-[13px] text-muted-foreground">{emptyLabel}</p>;
  return (
    <div className="space-y-3">
      {shown.map(({ day, events: es, tasks: ts }) => (
        <section key={day} aria-label={formatWeekday(day)}>
          <h3 className={cn("mb-1 flex items-baseline gap-2 px-1 text-xs font-medium", day === today ? "text-foreground" : "text-muted-foreground")}>
            {day === today || day === addDays(today, 1) ? relativeDayLabel(day, today) : formatWeekday(day)}
            <span className="font-normal text-muted-foreground">{formatDayMonth(day)}</span>
          </h3>
          {es.length + ts.length === 0 ? (
            <p className="px-1 text-xs text-muted-foreground">{emptyLabel}</p>
          ) : (
            <div className="space-y-1">
              {es.map((e) => (
                <EventChip key={e.id} event={e} timezone={timezone} day={day} onClick={onEvent ? () => onEvent(e) : undefined} />
              ))}
              {ts.map((t) => (
                <DueChip key={t.id} task={t} onClick={onTask ? () => onTask(t) : undefined} />
              ))}
            </div>
          )}
        </section>
      ))}
    </div>
  );
}
