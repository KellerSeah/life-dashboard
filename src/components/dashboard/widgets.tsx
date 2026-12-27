"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  CalendarDays,
  ChevronRight,
  ListChecks,
  Plus,
} from "lucide-react";
import type { Activity, Book, CalendarEvent, GoalWithCounts, Habit, Task, TaskCategory, WeeklyItem } from "@/lib/db/schema";
import { createTask } from "@/lib/actions/planner";
import { saveReminder } from "@/lib/actions/settings";
import { addDays, formatFullDate, formatWeekday, formatWeekdayShort, parseISODate, relativeDayLabel, startOfWeek, weekDays, type ISODate } from "@/lib/dates";
import { instantToZoned } from "@/lib/time";
import { quoteForDay } from "@/lib/quotes";
import { cn, percent, pluralize } from "@/lib/utils";
import { useSave } from "@/components/layout/save-status";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { Textarea } from "@/components/ui/form";
import { Badge, EmptyState, Progress, ProgressRing } from "@/components/ui/misc";
import { TaskDialog, type TaskDialogState } from "@/components/planner/task-dialog";
import { QuickAdd, sortTasks, TaskRow, useTaskActions } from "@/components/planner/task-parts";
import { WeeklyItemsCard } from "@/components/planner/weekly-sections";
import { eventSortKey, occursOn } from "@/components/calendar/agenda";
import type { CaptureLink } from "@/components/layout/quick-capture";
import { CheckToggle, HabitIconView, useCheckins } from "@/components/habits/habit-parts";
import { isScheduled } from "@/lib/habits";
import { goalPercent } from "@/lib/goals";
import type { WidgetSize } from "@/lib/dashboard";

/**
 * Adaptive widgets (Design 2.0). Each widget receives its presentation level
 * from its saved footprint (width × height, `widgetSize()`), never from
 * measuring the DOM, so resizing re-renders from the data already on the page
 * without a request or a layout-measurement loop.
 *   small  → summary: the key number and the first few items
 *   medium → preview: more items
 *   large  → full: everything, in two columns where width allows
 * Items that don't fit are counted and linked to the full page, never hidden silently.
 */
type Sized = {
  size?: WidgetSize;
  /** Width in columns (layout), for side-by-side compositions. */
  w?: number;
  /** Phone presentation: summary widgets become half-width tiles. */
  phone?: boolean;
  /** Other record types the capture widget can start (modules that are on). */
  captureLinks?: CaptureLink[];
};

const MONTH_SHORT = new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" });
const MONTH_LONG = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

/**
 * Shared widget frame (Design 2.0 Hybrid): one panel surface, an editorial
 * title with one line of supporting metadata, and an optional action. The
 * body is a flex column so widgets can pin content to the bottom.
 */
function Widget({
  title,
  meta,
  action,
  emphasis = "standard",
  children,
}: {
  title: string;
  meta?: React.ReactNode;
  action?: React.ReactNode;
  emphasis?: "hero" | "standard";
  children: React.ReactNode;
}) {
  const id = React.useId();
  return (
    <section aria-labelledby={id} className="flex h-full flex-col rounded-panel border border-border bg-card p-[calc(var(--density-pad)+4px)]">
      <header className="mb-2 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={id} className={cn("truncate font-semibold tracking-tight", emphasis === "hero" ? "text-[26px] leading-tight" : "text-[18px] leading-snug")}>
            {title}
          </h2>
          {meta && <p className="mt-0.5 truncate text-[13px] text-muted-foreground">{meta}</p>}
        </div>
        {action && <div className="flex shrink-0 items-center">{action}</div>}
      </header>
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </section>
  );
}

/**
 * Half-width summary tile (phones): one number, a label and one line of context.
 * The whole tile is a link named by its visible text (no separate aria-label,
 * so what's read matches what's shown).
 */
function Tile({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="flex h-full flex-col rounded-panel border border-border bg-card p-4">
      {children}
    </Link>
  );
}
const cap = (size: WidgetSize | undefined, small: number, medium: number) =>
  size === "large" ? Infinity : size === "medium" ? medium : small;

function MoreLink({ count, href, noun }: { count: number; href: string; noun: string }) {
  if (count <= 0) return null;
  return (
    <Link href={href} className="mt-2 inline-flex rounded-sm px-1 text-xs font-medium text-secondary-foreground underline-offset-4 hover:text-foreground hover:underline">
      {count} more {noun}
    </Link>
  );
}

/** Contains a widget's render error so the rest of the dashboard keeps working. */
export class WidgetBoundary extends React.Component<{ label: string; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <Card className="h-full">
        <CardBody className="flex h-full flex-col items-center justify-center gap-2 py-6 text-center" role="alert">
          <p className="text-[13px] font-medium">Couldn&apos;t show {this.props.label}.</p>
          <p className="text-xs text-muted-foreground">The rest of your dashboard is fine.</p>
          <Button size="sm" variant="outline" onClick={() => this.setState({ failed: false })}>
            Try again
          </Button>
        </CardBody>
      </Card>
    );
  }
}

/** Everything dashboard widgets read. Only the families a layout needs are loaded. */
export type WidgetData = {
  timezone: string;
  today: ISODate;
  weekStart: ISODate;
  reminder: string | null;
  agendaEvents?: CalendarEvent[];
  agendaDue?: Task[];
  habits?: Habit[];
  checkins?: { habitId: string; date: string }[];
  goals?: GoalWithCounts[];
  weekTasks: Task[];
  todayTasks: Task[];
  categories: TaskCategory[];
  priorities: WeeklyItem[];
  upcoming: Task[];
  reading: Book[];
  activities: Activity[];
};

export function OpenLink({ href, label, icon = "arrow" }: { href: string; label: string; icon?: "arrow" | "chevron" }) {
  return (
    <Button asChild variant="ghost" size="icon-sm" aria-label={label} title={label} className="text-muted-foreground">
      <Link href={href}>{icon === "chevron" ? <ChevronRight /> : <ArrowUpRight />}</Link>
    </Button>
  );
}

export function TodayWidget({ todayTasks, categories, today, weekStart, size }: WidgetData & Sized) {
  const save = useSave();
  const [tasks, setTasks] = React.useState(todayTasks);
  React.useEffect(() => setTasks(todayTasks), [todayTasks]);
  const actions = useTaskActions(setTasks);
  const [dialog, setDialog] = React.useState<TaskDialogState>(null);
  const catById = new Map(categories.map((c) => [c.id, c]));
  const done = tasks.filter((t) => t.completedAt).length;
  const high = tasks.filter((t) => t.priority === "high" && !t.completedAt).length;
  const limit = cap(size, 5, 10);
  const meta = tasks.length
    ? [pluralize(tasks.length, "task"), high ? `${high} high priority` : `${done} done`].join(" · ")
    : "Nothing planned yet";

  return (
    <Widget
      title="Today"
      meta={meta}
      emphasis={size === "small" ? "standard" : "hero"}
      action={<OpenLink href={`/planner?view=day&day=${today}`} label="Open today in planner" />}
    >
      {tasks.length === 0 ? (
        <p className="py-3 text-[13px] text-muted-foreground">Add what you want to get done today.</p>
      ) : (
        <div className={cn("divide-y divide-border", size === "large" && tasks.length > 6 && "sm:grid sm:grid-cols-2 sm:gap-x-6 sm:divide-y-0")}>
          {sortTasks(tasks, "priority")
            .slice(0, limit)
            .map((t) => (
              <TaskRow
                key={t.id}
                task={t}
                category={t.categoryId ? catById.get(t.categoryId) : undefined}
                today={today}
                onToggle={(v) => actions.toggle(t, v)}
                onEdit={() => setDialog({ mode: "edit", task: t })}
                onDelete={() => actions.remove(t)}
              />
            ))}
        </div>
      )}
      <MoreLink count={tasks.length - limit} href={`/planner?view=day&day=${today}`} noun="for today" />
      <div className="mt-auto pt-2">
        <QuickAdd
          placeholder="Add a task for today…"
          onAdd={async (title) => {
            const res = await save(() => createTask({ title, weekStart, day: today }));
            if (res.ok) setTasks((l) => [...l, res.data]);
            return res.ok;
          }}
        />
      </div>
      <TaskDialog state={dialog} onClose={() => setDialog(null)} categories={categories} />
    </Widget>
  );
}

export function WeekProgressWidget({ weekTasks, weekStart, today, phone }: WidgetData & Sized) {
  const days = weekDays(weekStart);
  const done = weekTasks.filter((t) => t.completedAt).length;
  const pct = percent(done, weekTasks.length);
  const perDay = days.map((d) => {
    const list = weekTasks.filter((t) => t.day === d);
    return { day: d, planned: list.length, done: list.filter((t) => t.completedAt).length };
  });
  const max = Math.max(1, ...perDay.map((d) => d.planned));
  const meta = weekTasks.length ? `${done} of ${pluralize(weekTasks.length, "task")}` : "Nothing planned this week";

  if (phone) {
    return (
      <Tile href="/planner">
        <div className="flex items-center gap-2.5">
          <ProgressRing value={pct} size={30} stroke={4} />
          <span className="text-metric">{pct}%</span>
        </div>
        <p className="mt-3 text-[14px] font-medium">Weekly progress</p>
        <p className="text-[12px] text-muted-foreground">{meta}</p>
      </Tile>
    );
  }

  return (
    <Widget title="Weekly progress" meta={meta} action={<span className="text-metric">{pct}%</span>}>
      {weekTasks.length === 0 ? (
        <EmptyState compact title="Nothing planned this week" description="Plan tasks in the weekly planner and progress shows here." />
      ) : (
        <ol className="mt-auto grid h-32 grid-cols-7 items-end gap-2 pt-4" aria-label="Tasks done per day this week">
          {perDay.map((d) => (
            <li key={d.day} className="flex h-full flex-col items-center justify-end gap-1.5" aria-label={`${formatWeekday(d.day)}: ${d.done} of ${d.planned} done`}>
              <div className="relative flex w-full max-w-7 flex-1 flex-col justify-end">
                <div className="relative w-full overflow-hidden rounded-[5px] bg-subtle" style={{ height: `${Math.max(6, (d.planned / max) * 100)}%` }}>
                  <div className="absolute inset-x-0 bottom-0 rounded-[5px] bg-secondary-foreground" style={{ height: `${d.planned ? (d.done / d.planned) * 100 : 0}%` }} />
                </div>
              </div>
              <span aria-hidden className={cn("text-[11px] text-muted-foreground", d.day === today && "font-semibold text-foreground")}>
                {formatWeekdayShort(d.day)}
              </span>
            </li>
          ))}
        </ol>
      )}
    </Widget>
  );
}

export function AreasWidget({ weekTasks, categories, size }: WidgetData & Sized) {
  const rows = categories
    .map((c) => {
      const list = weekTasks.filter((t) => t.categoryId === c.id);
      return { ...c, total: list.length, done: list.filter((t) => t.completedAt).length };
    })
    .filter((r) => r.total > 0)
    .sort((a, b) => b.total - a.total);
  const uncategorised = weekTasks.filter((t) => !t.categoryId);

  return (
    <Widget title="Progress by area" meta="This week, per category">
        {rows.length === 0 && uncategorised.length === 0 ? (
          <EmptyState compact title="No tasks this week" description="Categorised tasks show how each area of life is going." />
        ) : (
          <>
          <ul className={cn("space-y-3.5", size === "large" && "sm:grid sm:grid-cols-2 sm:gap-x-6 sm:gap-y-3.5 sm:space-y-0")}>
            {rows.slice(0, cap(size, 4, 8)).map((r) => (
              <li key={r.id}>
                <div className="mb-1.5 flex items-center justify-between text-[13px]">
                  <span className="flex items-center gap-2">
                    <span className="size-2 rounded-full" style={{ background: r.color }} />
                    {r.name}
                  </span>
                  <span className="text-xs text-muted-foreground tabular">
                    {r.done}/{r.total} · {percent(r.done, r.total)}%
                  </span>
                </div>
                <Progress value={percent(r.done, r.total)} color={r.color} />
              </li>
            ))}
            {uncategorised.length > 0 && (
              <li className="text-xs text-muted-foreground">
                + {pluralize(uncategorised.length, "uncategorised task")} ({uncategorised.filter((t) => t.completedAt).length} done)
              </li>
            )}
          </ul>
          <MoreLink count={rows.length - cap(size, 4, 8)} href="/planner?view=category" noun="areas" />
          </>
        )}
      </Widget>
  );
}

export function DeadlinesWidget({ upcoming, today, categories, weekStart, size }: WidgetData & Sized) {
  const catById = new Map(categories.map((c) => [c.id, c]));
  const limit = cap(size, 4, 8);
  return (
    <Widget title="Upcoming" meta="Deadlines in the next 14 days" action={<OpenLink href="/tasks/upcoming" label="Open upcoming tasks" icon="chevron" />}>
      {upcoming.length === 0 ? (
        <EmptyState compact title="No deadlines coming up" description="Add a deadline to a task and it will appear here." />
      ) : (
        <>
          <ul className={cn("divide-y divide-border", size === "large" && upcoming.length > 6 && "sm:grid sm:grid-cols-2 sm:gap-x-6 sm:divide-y-0")}>
            {upcoming.slice(0, limit).map((t) => {
              const overdue = t.deadline! < today;
              const cat = t.categoryId ? catById.get(t.categoryId) : undefined;
              const d = parseISODate(t.deadline!);
              return (
                <li key={t.id}>
                  <Link href={t.weekStart === weekStart ? "/planner" : `/planner/${t.weekStart}`} className="group flex items-center gap-3 py-2.5">
                    <span className={cn("flex w-11 shrink-0 flex-col items-center rounded-lg bg-muted py-1", overdue && "bg-destructive-soft")}>
                      <span className={cn("text-[9.5px] font-medium uppercase tracking-[0.12em] text-muted-foreground", overdue && "text-destructive")}>
                        {MONTH_SHORT.format(d)}
                      </span>
                      <span className="text-[17px] font-semibold leading-tight tabular">{d.getUTCDate()}</span>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-medium group-hover:underline">{t.title}</span>
                      <span className={cn("block truncate text-[12px] text-muted-foreground", overdue && "text-destructive")}>
                        {[relativeDayLabel(t.deadline!, today), t.dueTime, cat?.name].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
          <MoreLink count={upcoming.length - limit} href="/tasks/upcoming" noun="with deadlines" />
        </>
      )}
    </Widget>
  );
}

export function ReadingWidget({ books, size }: { books: Book[] } & Sized) {
  return (
    <Widget title="Currently reading" action={<OpenLink href="/planner" label="Manage in planner" />}>
        {books.length === 0 ? (
          <EmptyState
            compact
            title="No books in progress"
            description="Add a book from the weekly planner to track your reading."
            action={
              <Button asChild size="sm" variant="outline">
                <Link href="/planner">Go to planner</Link>
              </Button>
            }
          />
        ) : (
          <>
          <ul className="space-y-3">
            {books.slice(0, size === "small" ? 2 : 4).map((b) => {
              const pct = b.totalPages ? percent(b.currentPage ?? 0, b.totalPages) : null;
              return (
                <li key={b.id} className="px-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-[13.5px] font-medium">{b.title}</span>
                    {pct !== null && <span className="text-xs text-muted-foreground tabular">{pct}%</span>}
                  </div>
                  {b.author && <p className="truncate text-xs text-muted-foreground">{b.author}</p>}
                  {pct !== null && <Progress value={pct} className="mt-1.5" />}
                </li>
              );
            })}
          </ul>
          <MoreLink count={books.length - (size === "small" ? 2 : 4)} href="/planner" noun="books" />
          </>
        )}
      </Widget>
  );
}

export function ActivityWidget({ activities, weekStart, today, size }: { activities: Activity[]; weekStart: ISODate; today: ISODate } & Sized) {
  const days = weekDays(weekStart);
  const byType = new Map<string, number>();
  for (const a of activities) byType.set(a.type, (byType.get(a.type) ?? 0) + 1);
  const minutes = activities.reduce((s, a) => s + (a.durationMin ?? 0), 0);
  const activeDays = new Set(activities.map((a) => a.date)).size;

  return (
    <Widget title="This week's activity" action={<OpenLink href="/planner" label="Log in planner" />}>
      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-2 text-center">
          {[
            { v: activities.length, l: "sessions" },
            { v: activeDays, l: "active days" },
            { v: minutes, l: "minutes" },
          ].map((s) => (
            <div key={s.l} className="rounded-lg bg-muted/60 py-2.5">
              <p className="font-display text-xl font-medium tabular">{s.v}</p>
              <p className="text-[11px] text-muted-foreground">{s.l}</p>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {days.map((d) => {
            const n = activities.filter((a) => a.date === d).length;
            return (
              <div key={d} className="flex flex-col items-center gap-1">
                <span
                  className={cn("h-8 w-full rounded-md transition-colors", n ? "bg-success" : "bg-muted")}
                  style={n ? { opacity: Math.min(1, 0.55 + n * 0.2) } : undefined}
                  title={`${pluralize(n, "activity", "activities")} on ${formatWeekdayShort(d)}`}
                />
                <span className={cn("text-[10px] text-muted-foreground", d === today && "font-semibold text-accent")}>
                  {formatWeekdayShort(d).slice(0, 2)}
                </span>
              </div>
            );
          })}
        </div>
        {size === "small" ? null : byType.size > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {[...byType.entries()].map(([t, n]) => (
              <Badge key={t}>
                {t} × {n}
              </Badge>
            ))}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">No activities logged this week yet.</p>
        )}
      </div>
    </Widget>
  );
}

export function ReminderWidget({ reminder, today }: { reminder: string | null; today: ISODate }) {
  const save = useSave();
  const [editing, setEditing] = React.useState(false);
  const [value, setValue] = React.useState(reminder ?? "");
  React.useEffect(() => setValue(reminder ?? ""), [reminder]);
  const quote = quoteForDay(today);

  const commit = async () => {
    setEditing(false);
    if ((reminder ?? "") === value.trim()) return;
    await save(() => saveReminder(value));
  };

  return (
    <Widget title={value.trim() ? "Reminder" : "Quote of the day"}>
        {editing ? (
          <div className="space-y-2">
            <Textarea
              autoFocus
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onBlur={commit}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) commit();
                if (e.key === "Escape") {
                  setValue(reminder ?? "");
                  setEditing(false);
                }
              }}
              maxLength={500}
              rows={3}
              placeholder="A note to yourself — shown here every day."
              aria-label="Personal reminder"
            />
            <p className="text-[11px] text-muted-foreground">Saves when you click away. Leave empty to show a daily quote.</p>
          </div>
        ) : value.trim() ? (
          <button type="button" onClick={() => setEditing(true)} className="block w-full text-left" title="Click to edit">
            <p className="whitespace-pre-line font-display text-lg leading-snug">{value}</p>
          </button>
        ) : (
          <figure>
            <blockquote className="font-display text-lg leading-snug">&ldquo;{quote.text}&rdquo;</blockquote>
            <figcaption className="mt-2 text-xs text-muted-foreground">— {quote.author}</figcaption>
          </figure>
        )}
        {!editing && (
          <Button variant="link" size="sm" className="mt-3 text-xs" onClick={() => setEditing(true)}>
            {value.trim() ? "Edit reminder" : "Write a personal reminder instead"}
          </Button>
        )}
      </Widget>
  );
}


// ─── Phase 2 widgets ────────────────────────────────────────────────────────

/** Events from the loaded agenda window (next 7 days), flattened per day with a display time. */
function agendaRows(events: CalendarEvent[], from: ISODate, days: number, tz: string) {
  const rows: { key: string; day: ISODate; time: string; title: string; allDay: boolean }[] = [];
  for (let i = 0; i < days; i++) {
    const day = addDays(from, i);
    for (const e of events.filter((x) => occursOn(x, day, tz)).sort((a, b) => eventSortKey(a).localeCompare(eventSortKey(b)))) {
      const start = e.allDay ? null : instantToZoned(new Date(e.startsAt!), tz);
      rows.push({
        key: `${e.id}-${day}`,
        day,
        allDay: e.allDay,
        time: e.allDay || !start || start.date !== day ? "All day" : start.time,
        title: e.title,
      });
    }
  }
  return rows;
}

function MiniMonth({ today, marked }: { today: ISODate; marked: Set<ISODate> }) {
  const first = `${today.slice(0, 7)}-01`;
  const start = startOfWeek(first);
  const cells = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const weeks = Array.from({ length: 6 }, (_, w) => cells.slice(w * 7, w * 7 + 7)).filter((w) => w.some((d) => d.slice(0, 7) === today.slice(0, 7)));
  return (
    <table className="w-full table-fixed text-center text-[12.5px]" aria-label={MONTH_LONG.format(parseISODate(today))}>
      <thead>
        <tr>
          {weekDays(start).map((d) => (
            <th key={d} scope="col" className="pb-1.5 text-[11px] font-medium text-muted-foreground">
              <abbr title={formatWeekday(d)} className="no-underline">
                {formatWeekdayShort(d).slice(0, 1)}
              </abbr>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {weeks.map((w) => (
          <tr key={w[0]}>
            {w.map((d) => {
              const inMonth = d.slice(0, 7) === today.slice(0, 7);
              const isToday = d === today;
              return (
                <td key={d} className="p-0.5">
                  <Link
                    href={`/calendar/agenda/${d}`}
                    aria-label={`${formatFullDate(d)}${marked.has(d) ? ", has events" : ""}`}
                    aria-current={isToday ? "date" : undefined}
                    className={cn(
                      "relative mx-auto flex size-8 items-center justify-center rounded-lg tabular hover:bg-muted",
                      !inMonth && "text-muted-foreground",
                      isToday && "bg-control-active font-semibold text-foreground ring-1 ring-input",
                    )}
                  >
                    {Number(d.slice(8))}
                    {marked.has(d) && <span aria-hidden className="absolute bottom-1 size-1 rounded-full bg-foreground/70" />}
                  </Link>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function AgendaWidget({ today, timezone, agendaEvents = [], size, w, phone }: WidgetData & Sized) {
  const rows = agendaRows(agendaEvents, today, 7, timezone);
  const todays = rows.filter((r) => r.day === today);
  const next = todays.find((r) => !r.allDay);

  if (phone) {
    return (
      <Tile href={`/calendar/agenda/${today}`}>
        <div className="flex items-center gap-2.5">
          <CalendarDays className="size-[26px]" strokeWidth={1.75} />
          <span className="text-metric">{todays.length}</span>
        </div>
        <p className="mt-3 text-[14px] font-medium">Events today</p>
        <p className="text-[12px] text-muted-foreground">{next ? `Next: ${next.time}` : todays.length ? "All day" : "Nothing scheduled"}</p>
      </Tile>
    );
  }

  const marked = new Set(rows.map((r) => r.day));
  const list = rows.slice(0, size === "small" ? 3 : 6);
  const wide = (w ?? 1) >= 2;
  return (
    <Widget
      title={MONTH_LONG.format(parseISODate(today))}
      action={<OpenLink href={`/calendar/month/${today}`} label="Open calendar" icon="chevron" />}
    >
      <div className={cn("flex flex-1 flex-col gap-4", wide && "sm:grid sm:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] sm:gap-6")}>
        <MiniMonth today={today} marked={marked} />
        <div className="min-w-0">
          {wide && <p className="text-eyebrow mb-1 text-muted-foreground">Next 7 days</p>}
          {list.length === 0 ? (
            <p className="py-2 text-[13px] text-muted-foreground">Nothing scheduled in the next 7 days.</p>
          ) : (
            <ul className="divide-y divide-border border-t border-border sm:border-t-0">
              {list.map((r) => (
                <li key={r.key} className="flex items-baseline gap-3 py-2 text-[13.5px]">
                  <span className="w-[4.5rem] shrink-0 text-[12.5px] text-muted-foreground tabular">
                    {r.day === today ? r.time : `${formatWeekdayShort(r.day)}${r.allDay ? "" : ` ${r.time}`}`}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{r.title}</span>
                </li>
              ))}
            </ul>
          )}
          <MoreLink count={rows.length - list.length} href={`/calendar/agenda/${today}`} noun="this week" />
        </div>
      </div>
    </Widget>
  );
}

export function HabitsWidget({ today, habits = [], checkins = [], size }: WidgetData & Sized) {
  const ci = useCheckins(checkins);
  const scheduled = habits.filter((h) => isScheduled(h.scheduleHistory, today));
  const done = scheduled.filter((h) => ci.has(h.id, today)).length;
  return (
    <Widget title="Habit check-in"
        meta={scheduled.length ? `${done} of ${scheduled.length} done today` : undefined}
        action={<OpenLink href="/habits" label="Open habits" />}>
        {scheduled.length === 0 ? (
          <EmptyState compact title={habits.length ? "No habits scheduled today" : "No habits yet"} description={habits.length ? undefined : "Add habits on the Habits page."} />
        ) : (
          <>
          <ul className={cn("space-y-1", size === "large" && scheduled.length > 6 && "sm:grid sm:grid-cols-2 sm:gap-x-4 sm:space-y-0")}>
            {scheduled.slice(0, cap(size, 5, 12)).map((h) => (
              <li key={h.id} className="flex items-center gap-2.5">
                <HabitIconView icon={h.icon} className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate text-[13px]">{h.name}</span>
                <CheckToggle
                  habit={h}
                  date={today}
                  done={ci.has(h.id, today)}
                  scheduled
                  size="sm"
                  onChange={(v) => ci.toggle(h.id, today, v)}
                  label={`${h.name}: ${ci.has(h.id, today) ? "done" : "not done"} today`}
                />
              </li>
            ))}
          </ul>
          <MoreLink count={scheduled.length - cap(size, 5, 12)} href="/habits" noun="habits today" />
          </>
        )}
      </Widget>
  );
}

export function GoalsWidget({ goals = [], size }: WidgetData & Sized) {
  const limit = cap(size, 3, 6);
  return (
    <Widget title="Goals" meta={goals.length ? `${goals.length} active` : undefined} action={<OpenLink href="/goals" label="Open goals" icon="chevron" />}>
      {goals.length === 0 ? (
        <EmptyState compact title="No active goals" description="Add goals on the Goals page." />
      ) : (
        <>
          <ul className={cn("space-y-3.5", size === "large" && goals.length > 3 && "sm:grid sm:grid-cols-2 sm:gap-x-6 sm:space-y-0 sm:gap-y-3.5")}>
            {goals.slice(0, limit).map((g) => {
              const pct = goalPercent(g, g);
              return (
                <li key={g.id}>
                  <Link href={`/goals?open=${g.id}`} className="group grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5">
                    <ProgressRing value={pct} size={20} stroke={3} className="row-span-2" />
                    <span className="truncate text-[13.5px] font-medium group-hover:underline">{g.title}</span>
                    <span className="row-span-2 text-[12.5px] text-muted-foreground tabular">{pct}%</span>
                    <Progress value={pct} className="h-1" aria-label={`${g.title}: ${pct}%`} />
                  </Link>
                </li>
              );
            })}
          </ul>
          <MoreLink count={goals.length - limit} href="/goals" noun="goals" />
        </>
      )}
    </Widget>
  );
}

export function QuickCaptureWidget({ today, w, captureLinks = [] }: WidgetData & Sized) {
  const save = useSave();
  const input = React.useRef<HTMLDivElement>(null);
  const [plan, setPlan] = React.useState<"today" | "later">("today");
  const [added, setAdded] = React.useState<string[]>([]);
  const add = async (title: string) => {
    const res = await save(() => createTask({ title, day: plan === "today" ? today : null }), { success: plan === "today" ? "Added to today" : "Task added" });
    if (res.ok) setAdded((l) => [title, ...l].slice(0, 3));
    return res.ok;
  };
  const wide = (w ?? 1) >= 2;
  const focusInput = () => input.current?.querySelector("input")?.focus();
  return (
    <section aria-labelledby="capture-title" className={cn("grid h-full gap-density-gap", wide && "lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]")}>
      <div className="flex flex-col justify-center rounded-panel border border-border bg-card p-[calc(var(--density-pad)+4px)]">
        <div className="flex items-center gap-3.5">
          <span aria-hidden className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-muted">
            <Plus className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="capture-title" className="text-[18px] font-semibold tracking-tight">
              Capture
            </h2>
            <p className="text-[12.5px] text-muted-foreground">A task now; organise it later.</p>
          </div>
          <kbd className="hidden rounded border border-border px-1.5 py-0.5 font-sans text-[11px] text-secondary-foreground lg:inline" title="Press N anywhere to capture">
            N
          </kbd>
        </div>
        <div ref={input} className="mt-3">
          <QuickAdd onAdd={add} placeholder="Type a task and press Enter" />
        </div>
        <div className="mt-2 flex items-center justify-between gap-2">
          <div role="radiogroup" aria-label="Plan for" className="inline-flex rounded-md bg-muted p-0.5 text-xs">
            {(["today", "later"] as const).map((p) => (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={plan === p}
                onClick={() => setPlan(p)}
                className={cn("rounded px-2.5 py-1 font-medium text-muted-foreground pointer-coarse:py-2", plan === p && "bg-card text-foreground shadow-soft")}
              >
                {p === "today" ? "For today" : "Not planned"}
              </button>
            ))}
          </div>
          {added.length > 0 && (
            <p className="truncate text-xs text-muted-foreground" aria-live="polite">
              Added: {added[0]}
            </p>
          )}
        </div>
      </div>
      {wide && (
        <ul className={cn("grid grid-cols-2 gap-density-gap", (w ?? 1) >= 3 && "sm:grid-cols-4")} aria-label="Create">
          <li>
            <button type="button" onClick={focusInput} className={TILE}>
              <ListChecks className="size-5" strokeWidth={1.75} /> Task
            </button>
          </li>
          {captureLinks.map((l) => (
            <li key={l.href}>
              <Link href={l.href} className={TILE}>
                <l.icon className="size-5" strokeWidth={1.75} /> {l.label}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const TILE =
  "flex h-full min-h-[4.5rem] w-full flex-col items-center justify-center gap-2 rounded-panel border border-border bg-card text-[13.5px] font-medium transition-colors hover:bg-muted";

export function PrioritiesWidget(p: WidgetData) {
  return (
    <Widget title="Weekly priorities" action={<OpenLink href="/planner" label="Open planner" />}>
        <WeeklyItemsCard compact kind="priority" items={p.priorities} weekStart={p.weekStart} />
      </Widget>
  );
}

/** Renders a registered widget type. Unknown types return null (handled by the dashboard). */
export function renderWidget(type: string, d: WidgetData, size: WidgetSize = "small", opts: Omit<Sized, "size"> = {}): React.ReactNode {
  const p = { ...d, size, ...opts };
  switch (type) {
    case "today":
      return <TodayWidget {...p} />;
    case "agenda":
      return <AgendaWidget {...p} />;
    case "habits":
      return <HabitsWidget {...p} />;
    case "goals":
      return <GoalsWidget {...p} />;
    case "quick-capture":
      return <QuickCaptureWidget {...p} />;
    case "deadlines":
      return <DeadlinesWidget {...p} />;
    case "priorities":
      return <PrioritiesWidget {...p} />;
    case "week-progress":
      return <WeekProgressWidget {...p} />;
    case "areas":
      return <AreasWidget {...p} />;
    case "reading":
      return <ReadingWidget books={d.reading} size={size} />;
    case "activity":
      return <ActivityWidget activities={d.activities} weekStart={d.weekStart} today={d.today} size={size} />;
    case "reminder":
      return <ReminderWidget reminder={d.reminder} today={d.today} />;
    default:
      return null;
  }
}

/** Widget types shown as half-width summary tiles on phones. */
export const PHONE_TILE_TYPES: ReadonlySet<string> = new Set(["week-progress", "agenda"]);
