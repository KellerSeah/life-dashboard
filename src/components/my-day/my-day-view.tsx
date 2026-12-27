"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowUpRight, CalendarDays, ListChecks, Plus, Repeat, Star, Sun, SunDim } from "lucide-react";
import type { CalendarEvent, Habit, Task, TaskCategory, WeeklyItem } from "@/lib/db/schema";
import { createTask, setTaskPlan } from "@/lib/actions/planner";
import { formatFullDate, type ISODate } from "@/lib/dates";
import { isScheduled } from "@/lib/habits";
import { percent } from "@/lib/utils";
import { useSave } from "@/components/layout/save-status";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { DropdownMenuItem, EmptyState, Progress } from "@/components/ui/misc";
import { TaskDialog, type TaskDialogState } from "@/components/planner/task-dialog";
import { QuickAdd, sortTasks, TaskItem, useTaskActions } from "@/components/planner/task-parts";
import { AgendaList } from "@/components/calendar/agenda";
import { EventDialog, type EventDialogState } from "@/components/calendar/event-dialog";
import { CheckToggle, HabitIconView, useCheckins } from "@/components/habits/habit-parts";

/**
 * My Day: what you've planned for today, plus suggestions (tasks due today
 * or overdue that aren't planned yet). Adding or removing a task only changes
 * its planning date; deadlines are never changed and nothing is carried over
 * to tomorrow automatically.
 */
export function MyDayView({
  today,
  timezone,
  showCalendar,
  showHabits,
  planned: initialPlanned,
  due,
  events,
  habits,
  checkins,
  categories,
  priorities = [],
  showPlanner = false,
}: {
  today: ISODate;
  timezone: string;
  showCalendar: boolean;
  showHabits: boolean;
  planned: Task[];
  due: Task[];
  events: CalendarEvent[];
  habits: Habit[];
  checkins: { habitId: string; date: string }[];
  categories: TaskCategory[];
  /** This week's priorities from the Weekly Planner (read here; edited there). */
  priorities?: WeeklyItem[];
  showPlanner?: boolean;
}) {
  const save = useSave();
  const [planned, setPlanned] = React.useState(initialPlanned);
  React.useEffect(() => setPlanned(initialPlanned), [initialPlanned]);
  const [suggested, setSuggested] = React.useState(due);
  React.useEffect(() => setSuggested(due), [due]);
  const actions = useTaskActions(setPlanned);
  const [dialog, setDialog] = React.useState<TaskDialogState>(null);
  const [eventDialog, setEventDialog] = React.useState<EventDialogState>(null);
  const ci = useCheckins(checkins);
  const catById = React.useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const done = planned.filter((t) => t.completedAt).length;
  const todaysHabits = habits.filter((h) => isScheduled(h.scheduleHistory, today));
  const habitsDone = todaysHabits.filter((h) => ci.has(h.id, today)).length;

  const addToToday = async (t: Task) => {
    setSuggested((l) => l.filter((x) => x.id !== t.id));
    setPlanned((l) => [...l, { ...t, day: today }]);
    await save(() => setTaskPlan(t.id, today), { success: "Added to My Day" });
  };
  const removeFromToday = async (t: Task) => {
    setPlanned((l) => l.filter((x) => x.id !== t.id));
    if (!t.completedAt && t.deadline && t.deadline <= today) setSuggested((l) => [...l, { ...t, day: null }]);
    await save(() => setTaskPlan(t.id, null), { success: "Removed from My Day" });
  };
  const quickAdd = async (title: string) => {
    const res = await save(() => createTask({ title, day: today }));
    if (res.ok) setPlanned((l) => [...l, res.data]);
    return res.ok;
  };

  // At-a-glance figures, all from today's real records (no estimates or scores).
  const metrics = [
    { label: "Tasks done", value: planned.length ? `${done}/${planned.length}` : "0", note: planned.length ? `${percent(done, planned.length)}%` : "None planned" },
    ...(showHabits ? [{ label: "Habits", value: todaysHabits.length ? `${habitsDone}/${todaysHabits.length}` : "0", note: todaysHabits.length ? "Checked in today" : "None scheduled" }] : []),
    ...(showCalendar ? [{ label: "Events", value: String(events.length), note: events.length ? "On your agenda" : "Nothing scheduled" }] : []),
    ...(suggested.length ? [{ label: "Due, not planned", value: String(suggested.length), note: "See below" }] : []),
  ];
  const allDone = planned.length > 0 && done === planned.length;

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow={formatFullDate(today)}
        title="My Day"
        description={planned.length ? (allDone ? "Everything planned for today is done." : `${planned.length - done} of ${planned.length} planned tasks to go.`) : "Choose what you'll focus on today."}
        actions={
          <Button onClick={() => setDialog({ mode: "create", day: today })}>
            <Plus /> New task
          </Button>
        }
      />

      <dl className="grid grid-cols-2 gap-density-gap sm:grid-cols-[repeat(auto-fit,minmax(10rem,1fr))]" aria-label="Today at a glance">
        {metrics.map((m) => (
          <div key={m.label} className="flex flex-col rounded-panel border border-border bg-card p-4 md:p-[calc(var(--density-pad)+4px)]">
            {/* DOM order is label → value → note (valid <dl>); the value is shown first. */}
            <dt className="order-2 mt-3 text-[14px] font-medium">{m.label}</dt>
            <dd className="text-metric order-1">{m.value}</dd>
            <dd className="order-3 text-[12px] text-muted-foreground">{m.note}</dd>
          </div>
        ))}
      </dl>

      <div className="grid gap-density-gap lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-4">
          <Card>
            <CardHeader icon={<Sun />} title="Planned for today" description={planned.length ? `${done} of ${planned.length} done` : undefined} />
            <CardBody className="space-y-2">
              {planned.length > 0 && <Progress value={percent(done, planned.length)} />}
              <QuickAdd onAdd={quickAdd} placeholder="Add a task for today" />
              {allDone && (
                <p role="status" className="rounded-md bg-success-soft px-3 py-2 text-[13px] text-foreground">
                  You&apos;ve completed today&apos;s tasks.
                </p>
              )}
              {planned.length === 0 ? (
                <EmptyState
                  compact
                  title="Nothing planned yet"
                  description={suggested.length ? "Add a task above, or pick from the tasks due below." : "Add a task above to choose what you'll focus on today."}
                />
              ) : (
                <div className="divide-y divide-border">
                  {sortTasks(planned, "priority").map((t) => (
                    <TaskItem
                      key={t.id}
                      task={t}
                      category={t.categoryId ? catById.get(t.categoryId) : undefined}
                      today={today}
                      onToggle={(v) => actions.toggle(t, v)}
                      onEdit={() => setDialog({ mode: "edit", task: t })}
                      onDelete={() => actions.remove(t)}
                      menuExtra={
                        <DropdownMenuItem onSelect={() => removeFromToday(t)}>
                          <SunDim /> Remove from My Day
                        </DropdownMenuItem>
                      }
                    />
                  ))}
                </div>
              )}
            </CardBody>
          </Card>

          {suggested.length > 0 && (
            <Card>
              <CardHeader title="Due today or overdue" description="Not planned for today yet. Add the ones you'll work on." />
              <CardBody className="space-y-0.5">
                {suggested.map((t) => (
                  <div key={t.id} className="flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <TaskItem
                        task={t}
                        category={t.categoryId ? catById.get(t.categoryId) : undefined}
                        today={today}
                        showPlan
                        onToggle={async (v) => {
                          setSuggested((l) => l.filter((x) => x.id !== t.id));
                          await actions.toggle(t, v);
                        }}
                        onEdit={() => setDialog({ mode: "edit", task: t })}
                        onDelete={() => {
                          setSuggested((l) => l.filter((x) => x.id !== t.id));
                          void actions.remove(t);
                        }}
                      />
                    </div>
                    <Button variant="outline" size="sm" onClick={() => addToToday(t)} aria-label={`Add “${t.title}” to today`}>
                      <Plus /> Today
                    </Button>
                  </div>
                ))}
              </CardBody>
            </Card>
          )}
        </div>

        <div className="space-y-4">
          {showPlanner && (
            <Card>
              <CardHeader
                icon={<Star />}
                title="This week's priorities"
                action={
                  <Button asChild variant="ghost" size="icon-sm" aria-label="Open weekly planner">
                    <Link href="/planner">
                      <ArrowUpRight />
                    </Link>
                  </Button>
                }
              />
              <CardBody>
                {priorities.length === 0 ? (
                  <EmptyState compact title="No priorities set" description="Choose this week's priorities in the Weekly Planner." />
                ) : (
                  <ol className="space-y-1.5">
                    {priorities.map((p, i) => {
                      const done = p.taskId ? !!p.linkedTaskDone : p.done;
                      return (
                        <li key={p.id} className="flex items-start gap-2 text-[13px]">
                          <span className="w-3 shrink-0 text-center text-muted-foreground tabular">{i + 1}</span>
                          <span className={done ? "text-muted-foreground line-through" : undefined}>
                            {p.title}
                            {p.taskId && <ListChecks className="ml-1 inline size-3 text-muted-foreground" aria-label="Linked task" />}
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </CardBody>
            </Card>
          )}
          {showCalendar && (
            <Card>
              <CardHeader
                icon={<CalendarDays />}
                title="Agenda"
                action={
                  <Button asChild variant="ghost" size="icon-sm" aria-label="Open calendar">
                    <Link href={`/calendar/agenda/${today}`}>
                      <ArrowUpRight />
                    </Link>
                  </Button>
                }
              />
              <CardBody>
                <AgendaList
                  from={today}
                  days={1}
                  today={today}
                  timezone={timezone}
                  events={events}
                  dueTasks={[]}
                  onEvent={(e) => setEventDialog({ mode: "edit", event: e })}
                  emptyLabel="Nothing scheduled today"
                />
                <Button variant="ghost" size="sm" className="mt-2" onClick={() => setEventDialog({ mode: "create", date: today })}>
                  <Plus /> Add event
                </Button>
              </CardBody>
            </Card>
          )}

          {showHabits && (
            <Card>
              <CardHeader
                icon={<Repeat />}
                title="Habits"
                description={todaysHabits.length ? `${habitsDone} of ${todaysHabits.length} done` : undefined}
                action={
                  <Button asChild variant="ghost" size="icon-sm" aria-label="Open habits">
                    <Link href="/habits">
                      <ArrowUpRight />
                    </Link>
                  </Button>
                }
              />
              <CardBody>
                {todaysHabits.length === 0 ? (
                  <EmptyState compact title={habits.length ? "No habits scheduled today" : "No habits yet"} description={habits.length ? undefined : "Add habits on the Habits page."} />
                ) : (
                  <ul className="space-y-1">
                    {todaysHabits.map((h) => (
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
                )}
              </CardBody>
            </Card>
          )}
        </div>
      </div>

      <TaskDialog
        state={dialog}
        onClose={() => setDialog(null)}
        categories={categories}
        onSaved={(t) => setPlanned((l) => (t.day !== today ? l.filter((x) => x.id !== t.id) : l.some((x) => x.id === t.id) ? l.map((x) => (x.id === t.id ? t : x)) : [...l, t]))}
      />
      <EventDialog state={eventDialog} timezone={timezone} onClose={() => setEventDialog(null)} />
    </div>
  );
}
