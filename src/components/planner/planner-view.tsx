"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Inbox,
  ListFilter,
  Plus,
  Search,
  Tags,
  X,
} from "lucide-react";
import type { Activity, Book, Task, TaskCategory, WeeklyItem, WeeklyReflection } from "@/lib/db/schema";
import { createTask } from "@/lib/actions/planner";
import {
  addDays,
  formatDayMonth,
  formatWeekRange,
  formatWeekday,
  formatWeekdayShort,
  startOfWeek,
  weekDays,
  type ISODate,
} from "@/lib/dates";
import { cn, percent } from "@/lib/utils";
import { useSave } from "@/components/layout/save-status";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/form";
import { EmptyState, ProgressRing, SEGMENTED } from "@/components/ui/misc";
import { TaskDialog, type TaskDialogState } from "./task-dialog";
import { QuickAdd, sortTasks, TaskItem, useTaskActions, type SortMode } from "./task-parts";
import { ActivitiesCard, ReadingCard, ReflectionCard, WeeklyItemsCard } from "./weekly-sections";

export type PlannerView = "week" | "day" | "category";

type Props = {
  weekStart: ISODate;
  today: ISODate;
  currentWeek: ISODate;
  view: PlannerView;
  /** The view this user opens by default (Settings → Modules); omitted from the URL. */
  defaultView: PlannerView;
  selectedDay: ISODate | "anytime";
  tasks: Task[];
  categories: TaskCategory[];
  priorities: WeeklyItem[];
  goals: WeeklyItem[];
  reflection: WeeklyReflection | null;
  activities: Activity[];
  activityTypes: string[];
  reading: Book[];
};

type Filters = { q: string; category: string; priority: string; status: "all" | "open" | "done"; sort: SortMode };
const NO_FILTERS: Filters = { q: "", category: "", priority: "", status: "all", sort: "manual" };

export function PlannerView(props: Props) {
  const { weekStart, today, currentWeek, categories } = props;
  const router = useRouter();
  const save = useSave();

  const [tasks, setTasks] = React.useState(props.tasks);
  React.useEffect(() => setTasks(props.tasks), [props.tasks]);
  const actions = useTaskActions(setTasks);

  const [filters, setFilters] = React.useState<Filters>(NO_FILTERS);
  const [showFilters, setShowFilters] = React.useState(false);
  const [dialog, setDialog] = React.useState<TaskDialogState>(null);
  const days = weekDays(weekStart);
  const catById = React.useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  // View and selected day are pure UI state: kept locally and mirrored into the
  // query string (so links/refreshes restore them) without a server round-trip.
  const [view, setView] = React.useState<PlannerView>(props.view);
  const [selectedDay, setSelectedDay] = React.useState<ISODate | "anytime">(props.selectedDay);

  const syncQuery = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams(window.location.search);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) p.delete(k);
      else p.set(k, v);
    }
    const qs = p.toString();
    window.history.replaceState(null, "", qs ? `${window.location.pathname}?${qs}` : window.location.pathname);
  };

  const changeView = (v: PlannerView) => {
    setView(v);
    syncQuery({ view: v === props.defaultView ? null : v });
  };

  const changeDay = (d: ISODate | "anytime") => {
    setSelectedDay(d);
    syncQuery({ day: d });
  };

  /** Weeks are path segments (/planner/2026-11-30) so changing week is a real route change. */
  const weekHref = (ws: ISODate) => {
    const base = ws === currentWeek ? "/planner" : `/planner/${ws}`;
    return view === props.defaultView ? base : `${base}?view=${view}`;
  };

  // Keyboard: ←/→ to change week (when not typing).
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest("input, textarea, select, [contenteditable], [role=dialog], [role=menu]")) return;
      if (e.altKey || e.metaKey || e.ctrlKey) return;
      if (e.key === "ArrowLeft") router.push(weekHref(addDays(weekStart, -7)), { scroll: false });
      if (e.key === "ArrowRight") router.push(weekHref(addDays(weekStart, 7)), { scroll: false });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const filtered = React.useMemo(() => {
    const q = filters.q.trim().toLowerCase();
    return tasks.filter((t) => {
      if (q && !t.title.toLowerCase().includes(q) && !(t.notes ?? "").toLowerCase().includes(q)) return false;
      if (filters.category === "none" ? t.categoryId : filters.category && t.categoryId !== filters.category) return false;
      if (filters.priority && t.priority !== filters.priority) return false;
      if (filters.status === "open" && t.completedAt) return false;
      if (filters.status === "done" && !t.completedAt) return false;
      return true;
    });
  }, [tasks, filters]);

  const filtersActive = JSON.stringify(filters) !== JSON.stringify(NO_FILTERS);
  const done = tasks.filter((t) => t.completedAt).length;
  const pct = percent(done, tasks.length);

  const quickAdd = async (title: string, day: ISODate | null, categoryId?: string | null) => {
    const res = await save(() => createTask({ title, weekStart, day, categoryId: categoryId ?? null }));
    if (res.ok) setTasks((l) => [...l, res.data]);
    return res.ok;
  };

  const toggle = async (task: Task, value: boolean) => {
    const res = await actions.toggle(task, value);
    if (res.ok && value) {
      const remaining = tasks.filter((t) => !t.completedAt && t.id !== task.id).length;
      if (remaining === 0 && tasks.length > 1) toast.success("Every task this week is done. Well played.");
    }
  };

  const renderTask = (t: Task, opts?: { showDay?: boolean; draggable?: boolean }) => (
    <TaskItem
      key={t.id}
      task={t}
      category={t.categoryId ? catById.get(t.categoryId) : undefined}
      today={today}
      showDay={opts?.showDay}
      draggable={opts?.draggable}
      onToggle={(v) => toggle(t, v)}
      onEdit={() => setDialog({ mode: "edit", task: t })}
      onDelete={() => actions.remove(t)}
      onNextWeek={() => actions.nextWeek(t)}
      onMoveToDay={(d) => actions.moveToDay(t, d)}
    />
  );

  const isCurrent = weekStart === currentWeek;
  const relative =
    isCurrent ? "This week" : weekStart === addDays(currentWeek, 7) ? "Next week" : weekStart === addDays(currentWeek, -7) ? "Last week" : null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="min-w-0">
          <p className="text-eyebrow text-secondary-foreground">Weekly Planner · {relative ?? "Week of"}</p>
          <h1 className="mt-2.5 text-[30px] font-semibold leading-[1.08] tracking-[-0.03em] md:text-[36px]">
            {formatWeekRange(weekStart)}
          </h1>
          <div className="mt-3 flex items-center gap-1">
            <Button asChild variant="outline" size="icon-sm" aria-label="Previous week">
              <Link href={weekHref(addDays(weekStart, -7))} scroll={false}>
                <ChevronLeft />
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm" className={cn(isCurrent && "pointer-events-none opacity-50")} aria-disabled={isCurrent}>
              <Link href={weekHref(currentWeek)} scroll={false} tabIndex={isCurrent ? -1 : undefined}>
                This week
              </Link>
            </Button>
            <Button asChild variant="outline" size="icon-sm" aria-label="Next week">
              <Link href={weekHref(addDays(weekStart, 7))} scroll={false}>
                <ChevronRight />
              </Link>
            </Button>
            <label className="ml-1 min-w-0 shrink">
              <span className="sr-only">Jump to week containing date</span>
              <Input
                type="date"
                className="h-8 w-[150px] max-w-full text-[13px] pointer-coarse:h-10"
                value={weekStart}
                onChange={(e) => e.target.value && router.push(weekHref(startOfWeek(e.target.value)), { scroll: false })}
              />
            </label>
          </div>
        </div>

        <Card className="flex items-center gap-4 px-5 py-4 md:min-w-[260px]">
          <ProgressRing value={pct} size={44} stroke={4} />
          <div>
            <p className="text-xs font-medium text-muted-foreground">Weekly completion</p>
            <p className="mt-0.5 text-[22px] font-medium leading-tight tracking-tight tabular">{tasks.length ? `${done}/${tasks.length}` : "0"}</p>
            <p className="text-xs text-secondary-foreground">{tasks.length ? "tasks done" : "No tasks planned yet"}</p>
          </div>
        </Card>
      </div>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        {/* A view switcher, not tabs with panels: a radio group (Radix Tabs pointed aria-controls at panels that don't exist). */}
        <div role="radiogroup" aria-label="Planner view" className={SEGMENTED.list}>
          {(
            [
              ["week", Columns3, "Week"],
              ["day", CalendarDays, "Day"],
              ["category", Tags, "Category"],
            ] as const
          ).map(([id, Icon, label]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={view === id}
              onClick={() => changeView(id)}
              className={cn(SEGMENTED.item, view === id && SEGMENTED.active)}
            >
              <Icon /> {label}
            </button>
          ))}
        </div>
        <div className="relative ml-auto w-full sm:w-56 md:ml-auto">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={filters.q}
            onChange={(e) => setFilters((f) => ({ ...f, q: e.target.value }))}
            placeholder="Search tasks"
            aria-label="Search tasks"
            className="pl-8"
          />
        </div>
        <Button variant={showFilters || filtersActive ? "secondary" : "outline"} onClick={() => setShowFilters((s) => !s)} aria-expanded={showFilters}>
          <ListFilter /> Filter
          {filtersActive && <span className="size-1.5 rounded-full bg-accent" />}
        </Button>
        <Button onClick={() => setDialog({ mode: "create", weekStart, day: view === "day" && selectedDay !== "anytime" ? selectedDay : days.includes(today) ? today : null })}>
          <Plus /> New task
        </Button>
      </div>

      {showFilters && (
        <div className="grid animate-rise gap-2 rounded-lg border border-border bg-card p-3 sm:grid-cols-2 lg:grid-cols-[repeat(4,minmax(0,1fr))_auto]">
          <Select aria-label="Category" value={filters.category} onChange={(e) => setFilters((f) => ({ ...f, category: e.target.value }))}>
            <option value="">All categories</option>
            <option value="none">Uncategorised</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          <Select aria-label="Priority" value={filters.priority} onChange={(e) => setFilters((f) => ({ ...f, priority: e.target.value }))}>
            <option value="">All priorities</option>
            <option value="high">High priority</option>
            <option value="medium">Medium priority</option>
            <option value="low">Low priority</option>
          </Select>
          <Select aria-label="Status" value={filters.status} onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value as Filters["status"] }))}>
            <option value="all">All tasks</option>
            <option value="open">Open</option>
            <option value="done">Completed</option>
          </Select>
          <Select aria-label="Sort" value={filters.sort} onChange={(e) => setFilters((f) => ({ ...f, sort: e.target.value as SortMode }))}>
            <option value="manual">Sort: order added</option>
            <option value="priority">Sort: priority</option>
            <option value="deadline">Sort: deadline</option>
          </Select>
          <Button variant="ghost" onClick={() => setFilters(NO_FILTERS)} disabled={!filtersActive}>
            <X /> Clear
          </Button>
        </div>
      )}

      {/* Board */}
      {view === "week" && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[...days, null].map((d) => {
            const list = sortTasks(filtered.filter((t) => t.day === d), filters.sort);
            const all = tasks.filter((t) => t.day === d);
            return (
              <DayColumn
                key={d ?? "anytime"}
                title={d ? formatWeekday(d) : "Anytime"}
                subtitle={d ? formatDayMonth(d) : "This week"}
                isToday={d === today}
                isPast={!!d && d < today}
                count={{ done: all.filter((t) => t.completedAt).length, total: all.length }}
                onDropTask={(id) => {
                  const t = tasks.find((x) => x.id === id);
                  if (t) actions.moveToDay(t, d);
                }}
              >
                {list.map((t) => renderTask(t, { draggable: true }))}
                {filtersActive && all.length > 0 && list.length === 0 && (
                  <p className="px-2 py-1 text-xs text-muted-foreground">No matches</p>
                )}
                <QuickAdd onAdd={(title) => quickAdd(title, d)} />
              </DayColumn>
            );
          })}
        </div>
      )}

      {view === "day" && (
        <DayView
          days={days}
          today={today}
          selected={selectedDay}
          tasks={tasks}
          filtered={filtered}
          sort={filters.sort}
          onSelect={changeDay}
          renderTask={renderTask}
          onAdd={quickAdd}
        />
      )}

      {view === "category" && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {[...categories.map((c) => ({ id: c.id as string | null, name: c.name, color: c.color })), { id: null, name: "Uncategorised", color: "var(--muted-foreground)" }].map((c) => {
            const all = tasks.filter((t) => (t.categoryId ?? null) === c.id);
            const list = sortTasks(filtered.filter((t) => (t.categoryId ?? null) === c.id), filters.sort);
            if (c.id === null && all.length === 0) return null;
            const doneN = all.filter((t) => t.completedAt).length;
            return (
              <Card key={c.id ?? "none"} className="p-3">
                <div className="flex items-center gap-2 px-2 pb-2 pt-1">
                  <span className="size-2.5 rounded-full" style={{ background: c.color }} />
                  <h3 className="text-[14px] font-semibold">{c.name}</h3>
                  <span className="ml-auto text-xs text-muted-foreground tabular">
                    {all.length ? `${doneN}/${all.length}` : ""}
                  </span>
                </div>
                {all.length > 0 && (
                  <div className="mx-2 mb-2 h-1 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${percent(doneN, all.length)}%`, background: c.color }} />
                  </div>
                )}
                <div className="space-y-0.5">{list.map((t) => renderTask(t, { showDay: true }))}</div>
                <QuickAdd placeholder={`Add to ${c.name}…`} onAdd={(title) => quickAdd(title, days.includes(today) ? today : null, c.id)} />
              </Card>
            );
          })}
        </div>
      )}

      {/* Week sections */}
      <div className="grid gap-4 lg:grid-cols-3">
        <WeeklyItemsCard kind="priority" items={props.priorities} weekStart={weekStart} />
        <WeeklyItemsCard kind="goal" items={props.goals} weekStart={weekStart} />
        <ActivitiesCard activities={props.activities} weekStart={weekStart} today={today} knownTypes={props.activityTypes} />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <ReflectionCard key={weekStart} reflection={props.reflection} weekStart={weekStart} />
        </div>
        <ReadingCard books={props.reading} today={today} />
      </div>

      <TaskDialog
        state={dialog}
        onClose={() => setDialog(null)}
        categories={categories}
        onSaved={(t) =>
          setTasks((l) => {
            const exists = l.some((x) => x.id === t.id);
            if (t.weekStart !== weekStart) return l.filter((x) => x.id !== t.id);
            return exists ? l.map((x) => (x.id === t.id ? t : x)) : [...l, t];
          })
        }
      />
    </div>
  );
}

function DayColumn({
  title,
  subtitle,
  isToday,
  isPast,
  count,
  onDropTask,
  children,
}: {
  title: string;
  subtitle: string;
  isToday: boolean;
  isPast: boolean;
  count: { done: number; total: number };
  onDropTask: (id: string) => void;
  children: React.ReactNode;
}) {
  const [over, setOver] = React.useState(false);
  return (
    <section
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("text/task-id")) {
          e.preventDefault();
          setOver(true);
        }
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const id = e.dataTransfer.getData("text/task-id");
        if (id) onDropTask(id);
      }}
      className={cn(
        "flex min-h-28 flex-col rounded-panel border bg-card p-2.5 transition-[border-color,background] duration-[var(--duration-fast)] sm:min-h-40",
        isToday ? "border-input" : "border-border",
        over && "border-foreground/50 bg-control-active",
      )}
      aria-label={`${title} ${subtitle}`}
    >
      <header className="flex items-baseline gap-2 px-2 pb-2 pt-1.5">
        <h2 className={cn("text-[16px] font-semibold tracking-tight", isPast && !isToday && "text-muted-foreground")}>{title}</h2>
        <span className="text-xs text-muted-foreground">{subtitle}</span>
        {isToday && <span className="rounded-sm bg-primary px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-primary-foreground">Today</span>}
        {count.total > 0 && (
          <span className="ml-auto text-[11px] text-muted-foreground tabular">
            {count.done}/{count.total}
          </span>
        )}
      </header>
      <div className="flex-1 divide-y divide-border">{children}</div>
    </section>
  );
}

function DayView({
  days,
  today,
  selected,
  tasks,
  filtered,
  sort,
  onSelect,
  renderTask,
  onAdd,
}: {
  days: ISODate[];
  today: ISODate;
  selected: ISODate | "anytime";
  tasks: Task[];
  filtered: Task[];
  sort: SortMode;
  onSelect: (d: ISODate | "anytime") => void;
  renderTask: (t: Task) => React.ReactNode;
  onAdd: (title: string, day: ISODate | null) => Promise<boolean>;
}) {
  const sel = selected === "anytime" ? null : selected;
  const list = sortTasks(filtered.filter((t) => t.day === sel), sort);
  const all = tasks.filter((t) => t.day === sel);
  const doneN = all.filter((t) => t.completedAt).length;

  return (
    <div className="space-y-3">
      <div className="scrollbar-thin -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
        {[...days, "anytime" as const].map((d) => {
          const n = tasks.filter((t) => t.day === (d === "anytime" ? null : d));
          const active = d === selected;
          return (
            <button
              key={d}
              type="button"
              onClick={() => onSelect(d)}
              aria-pressed={active}
              className={cn(
                "flex min-w-[64px] shrink-0 flex-col items-center rounded-lg border px-3 py-2 transition-colors",
                active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:bg-muted",
              )}
            >
              <span className={cn("text-[11px] uppercase tracking-wide", active ? "opacity-80" : "text-muted-foreground")}>
                {d === "anytime" ? "Any" : formatWeekdayShort(d)}
              </span>
              <span className="font-display text-lg leading-tight">{d === "anytime" ? <Inbox className="my-0.5 size-4" /> : Number(d.slice(8))}</span>
              <span className={cn("text-[10px] tabular", active ? "opacity-80" : "text-muted-foreground")}>
                {n.length ? `${n.filter((t) => t.completedAt).length}/${n.length}` : d === today ? "today" : "–"}
              </span>
            </button>
          );
        })}
      </div>
      <Card className="p-3">
        <div className="flex items-baseline gap-2 px-2 pb-2 pt-1">
          <h2 className="font-display text-xl font-medium">{sel ? formatWeekday(sel) : "Anytime this week"}</h2>
          {sel && <span className="text-sm text-muted-foreground">{formatDayMonth(sel)}</span>}
          {all.length > 0 && <span className="ml-auto text-xs text-muted-foreground tabular">{doneN} of {all.length} done</span>}
        </div>
        {all.length === 0 ? (
          <EmptyState compact title="Nothing planned" description="Add a task below to plan this day." className="mx-2 mb-2" />
        ) : (
          <div className="space-y-0.5">
            {list.map((t) => renderTask(t))}
            {list.length === 0 && <p className="px-2 py-1 text-xs text-muted-foreground">No tasks match your filters.</p>}
          </div>
        )}
        <QuickAdd onAdd={(title) => onAdd(title, sel)} autoFocus={false} />
      </Card>
    </div>
  );
}
