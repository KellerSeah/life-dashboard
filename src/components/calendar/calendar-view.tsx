"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import type { CalendarEvent, Task, TaskCategory } from "@/lib/db/schema";
import { addDays, formatDayMonth, formatWeekRange, formatWeekdayShort, parseISODate, type ISODate } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { TaskDialog, type TaskDialogState } from "@/components/planner/task-dialog";
import { AgendaList, DueChip, EventChip, eventSortKey, occursOn } from "./agenda";
import { EventDialog, type EventDialogState } from "./event-dialog";
import { SEGMENTED } from "@/components/ui/misc";

export type CalView = "month" | "week" | "agenda";

const monthFmt = new Intl.DateTimeFormat("en-SG", { month: "long", year: "numeric", timeZone: "UTC" });
const monthLabel = (d: ISODate) => monthFmt.format(parseISODate(d));

function shiftMonth(date: ISODate, n: number): ISODate {
  const d = parseISODate(`${date.slice(0, 7)}-01`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
}

const href = (view: CalView, date: ISODate, today: ISODate) =>
  view === "month" ? (date.slice(0, 7) === today.slice(0, 7) ? "/calendar" : `/calendar/${date}`) : `/calendar/${view}/${date}`;

export function CalendarView({
  view,
  date,
  from,
  days,
  today,
  timezone,
  openNew,
  openId,
  events: initialEvents,
  dueTasks,
  categories,
}: {
  view: CalView;
  date: ISODate;
  from: ISODate;
  days: number;
  today: ISODate;
  timezone: string;
  openNew: boolean;
  openId: string | null;
  events: CalendarEvent[];
  dueTasks: Task[];
  categories: TaskCategory[];
}) {
  const router = useRouter();
  const [events, setEvents] = React.useState(initialEvents);
  React.useEffect(() => setEvents(initialEvents), [initialEvents]);
  const [dialog, setDialog] = React.useState<EventDialogState>(null);
  const [taskDialog, setTaskDialog] = React.useState<TaskDialogState>(null);
  const [selected, setSelected] = React.useState<ISODate>(date >= from && date <= addDays(from, days - 1) ? date : from);

  React.useEffect(() => {
    if (openNew) setDialog({ mode: "create", date: selected });
    else if (openId) {
      const e = initialEvents.find((x) => x.id === openId);
      if (e) setDialog({ mode: "edit", event: e });
    }
    if (openNew || openId) window.history.replaceState(null, "", window.location.pathname);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const prev = view === "month" ? shiftMonth(date, -1) : addDays(date, view === "week" ? -7 : -14);
  const next = view === "month" ? shiftMonth(date, 1) : addDays(date, view === "week" ? 7 : 14);
  const title = view === "month" ? monthLabel(date) : view === "week" ? formatWeekRange(from) : `${formatDayMonth(from)} – ${formatDayMonth(addDays(from, days - 1))}`;

  // Keyboard: ←/→ to move (when not typing).
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest("input, textarea, select, [contenteditable], [role=dialog], [role=menu]") || e.altKey || e.metaKey || e.ctrlKey) return;
      if (e.key === "ArrowLeft") router.push(href(view, prev, today));
      if (e.key === "ArrowRight") router.push(href(view, next, today));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const onSaved = (e: CalendarEvent) => setEvents((l) => (l.some((x) => x.id === e.id) ? l.map((x) => (x.id === e.id ? e : x)) : [...l, e]));
  const onDeleted = (id: string) => setEvents((l) => l.filter((x) => x.id !== id));
  const openEvent = (e: CalendarEvent) => setDialog({ mode: "edit", event: e });
  const openTask = (t: Task) => setTaskDialog({ mode: "edit", task: t });
  const dayEvents = (d: ISODate) => events.filter((e) => occursOn(e, d, timezone)).sort((a, b) => eventSortKey(a).localeCompare(eventSortKey(b)));
  const dayTasks = (d: ISODate) => dueTasks.filter((t) => t.deadline === d);

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Calendar"
        title={title}
        actions={
          <Button onClick={() => setDialog({ mode: "create", date: selected })}>
            <Plus /> New event
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <Button asChild variant="outline" size="icon-sm" aria-label="Previous">
            <Link href={href(view, prev, today)}>
              <ChevronLeft />
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href={href(view, today, today)}>Today</Link>
          </Button>
          <Button asChild variant="outline" size="icon-sm" aria-label="Next">
            <Link href={href(view, next, today)}>
              <ChevronRight />
            </Link>
          </Button>
        </div>
        <nav aria-label="Calendar view" className={cn(SEGMENTED.list, "ml-auto max-sm:ml-0 max-sm:grid max-sm:w-full max-sm:grid-cols-3")}>
          {(["month", "week", "agenda"] as const).map((v) => (
            <Link
              key={v}
              href={href(v, view === "month" && v !== "month" ? selected : date, today)}
              aria-current={v === view ? "page" : undefined}
              className={cn(SEGMENTED.item, "capitalize", v === view && SEGMENTED.active)}
            >
              {v}
            </Link>
          ))}
        </nav>
      </div>

      <p className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5"><span className="h-3 w-1 rounded-sm bg-accent" aria-hidden /> Events</span>
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm border border-dashed border-input" aria-hidden /> Task due dates</span>
      </p>

      {view === "month" && (
        <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
          <Card className="overflow-hidden">
            <div className="grid grid-cols-7 border-b border-border text-center text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
              {Array.from({ length: 7 }, (_, i) => (
                <div key={i} className="py-2">
                  {formatWeekdayShort(addDays(from, i))}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7">
              {Array.from({ length: days }, (_, i) => addDays(from, i)).map((d, i) => {
                const es = dayEvents(d);
                const ts = dayTasks(d);
                const inMonth = d.slice(0, 7) === date.slice(0, 7);
                const total = es.length + ts.length;
                return (
                  <div
                    key={d}
                    className={cn(
                      "relative min-h-14 border-border p-1 sm:min-h-24",
                      i % 7 !== 6 && "border-r",
                      i < days - 7 && "border-b",
                      !inMonth && "bg-background/40",
                      selected === d && "shadow-[inset_0_0_0_2px_var(--input)]",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => setSelected(d)}
                      onDoubleClick={() => setDialog({ mode: "create", date: d })}
                      aria-label={`${formatDayMonth(d)}${total ? `, ${total} item${total > 1 ? "s" : ""}` : ""}`}
                      aria-pressed={selected === d}
                      className="absolute inset-0 rounded-none focus-visible:outline-offset-[-2px]"
                    />
                    <span
                      className={cn(
                        "relative z-[1] ml-auto flex size-6 items-center justify-center rounded-full text-xs tabular pointer-events-none",
                        d === today ? "bg-primary font-semibold text-primary-foreground" : inMonth ? "text-foreground" : "text-muted-foreground",
                      )}
                    >
                      {Number(d.slice(8))}
                    </span>
                    {/* Phones: dots. Larger screens: up to 3 chips. */}
                    {total > 0 && (
                      <div className="pointer-events-none relative z-[1] mt-1 flex justify-center gap-0.5 sm:hidden" aria-hidden>
                        {es.length > 0 && <span className="size-1.5 rounded-full bg-accent" />}
                        {ts.length > 0 && <span className="size-1.5 rounded-full border border-input" />}
                      </div>
                    )}
                    <div className="relative z-[1] mt-0.5 hidden space-y-0.5 sm:block">
                      {es.slice(0, 3).map((e) => (
                        <EventChip key={e.id} event={e} timezone={timezone} day={d} compact onClick={() => openEvent(e)} />
                      ))}
                      {ts.slice(0, Math.max(0, 3 - es.length)).map((t) => (
                        <DueChip key={t.id} task={t} compact onClick={() => openTask(t)} />
                      ))}
                      {total > 3 && (
                        <button type="button" onClick={() => setSelected(d)} className="min-h-6 px-1 text-[11px] text-muted-foreground hover:text-foreground">
                          +{total - 3} more
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>
          <Card className="p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">{formatDayMonth(selected)}</h2>
              <Button variant="ghost" size="sm" onClick={() => setDialog({ mode: "create", date: selected })}>
                <Plus /> Add
              </Button>
            </div>
            <AgendaList
              from={selected}
              days={1}
              today={today}
              timezone={timezone}
              events={events}
              dueTasks={dueTasks}
              onEvent={openEvent}
              onTask={openTask}
              emptyLabel="Nothing scheduled"
            />
          </Card>
        </div>
      )}

      {view === "week" && (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
          {Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((d) => (
            <Card key={d} className={cn("flex min-h-28 flex-col p-2", d === today && "border-input")}>
              <div className="mb-1.5 flex items-center justify-between">
                <span className={cn("text-xs font-medium", d === today ? "text-foreground" : "text-muted-foreground")}>
                  {formatWeekdayShort(d)} <span className="tabular">{Number(d.slice(8))}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setDialog({ mode: "create", date: d })}
                  className="flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                  aria-label={`Add event on ${formatDayMonth(d)}`}
                >
                  <Plus className="size-3.5" />
                </button>
              </div>
              <div className="space-y-1">
                {dayEvents(d).map((e) => (
                  <EventChip key={e.id} event={e} timezone={timezone} day={d} onClick={() => openEvent(e)} />
                ))}
                {dayTasks(d).map((t) => (
                  <DueChip key={t.id} task={t} onClick={() => openTask(t)} />
                ))}
                {dayEvents(d).length + dayTasks(d).length === 0 && <p className="px-1 text-xs text-muted-foreground">Nothing scheduled</p>}
              </div>
            </Card>
          ))}
        </div>
      )}

      {view === "agenda" && (
        <Card className="p-3 sm:p-4">
          <AgendaList
            from={from}
            days={days}
            today={today}
            timezone={timezone}
            events={events}
            dueTasks={dueTasks}
            onEvent={openEvent}
            onTask={openTask}
            hideEmptyDays
            emptyLabel="Nothing scheduled in the next two weeks"
          />
        </Card>
      )}

      <EventDialog state={dialog} timezone={timezone} onClose={() => setDialog(null)} onSaved={onSaved} onDeleted={onDeleted} />
      <TaskDialog state={taskDialog} onClose={() => setTaskDialog(null)} categories={categories} />
    </div>
  );
}

