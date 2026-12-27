"use client";

import * as React from "react";
import { Archive, ArchiveRestore, ChevronDown, MoreHorizontal, Pencil, Plus, Repeat, Trash2 } from "lucide-react";
import type { Habit } from "@/lib/db/schema";
import { deleteHabit, setHabitArchived } from "@/lib/actions/habits";
import { addDays, formatDayMonth, formatWeekdayShort, startOfWeek, type ISODate } from "@/lib/dates";
import { describeSchedule, habitStats, isScheduled } from "@/lib/habits";
import { cn } from "@/lib/utils";
import { useSave } from "@/components/layout/save-status";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useConfirm } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, EmptyState } from "@/components/ui/misc";
import { CheckToggle, HabitIconView, habitColorVars, useCheckins } from "./habit-parts";
import { HabitDialog, type HabitDialogState } from "./habit-dialog";

export function HabitsView({
  today,
  openNew,
  habits,
  checkins,
  archived,
  from,
}: {
  today: ISODate;
  openNew: boolean;
  habits: Habit[];
  checkins: { habitId: string; date: string }[];
  archived: Habit[];
  from: ISODate;
}) {
  const save = useSave();
  const confirm = useConfirm();
  const ci = useCheckins(checkins);
  const [dialog, setDialog] = React.useState<HabitDialogState>(null);
  const [expanded, setExpanded] = React.useState<string | null>(null);
  const [showArchived, setShowArchived] = React.useState(false);
  const week = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));

  React.useEffect(() => {
    if (openNew) {
      setDialog({ mode: "create" });
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, [openNew]);

  const scheduledToday = habits.filter((h) => isScheduled(h.scheduleHistory, today));
  const doneToday = scheduledToday.filter((h) => ci.has(h.id, today)).length;

  const archive = (h: Habit, value: boolean) => save(() => setHabitArchived(h.id, value), { success: value ? "Habit archived" : "Habit restored" });
  const remove = async (h: Habit) => {
    const ok = await confirm({
      title: `Delete “${h.name}”?`,
      description: "The habit and all of its check-in history will be permanently deleted. Archive it instead to keep the history.",
    });
    if (ok) await save(() => deleteHabit(h.id), { success: "Habit deleted" });
  };

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Productivity"
        title="Habits"
        description={
          habits.length
            ? scheduledToday.length
              ? `${doneToday} of ${scheduledToday.length} done today`
              : "Nothing scheduled today"
            : "Build routines on your own schedule."
        }
        actions={
          <Button onClick={() => setDialog({ mode: "create" })}>
            <Plus /> New habit
          </Button>
        }
      />

      {habits.length > 0 && <HabitSummary habits={habits} today={today} doneToday={doneToday} scheduledToday={scheduledToday.length} datesFor={ci.datesFor} />}

      {habits.length === 0 ? (
        <EmptyState
          icon={<Repeat />}
          title="No habits yet"
          description="Add a habit and choose the days it applies to. Check in each day you do it."
          action={<Button onClick={() => setDialog({ mode: "create" })}>Add a habit</Button>}
        />
      ) : (
        <Card className="overflow-hidden">
          {/* Column headings for the last 7 days (wider screens). */}
          <div className="hidden items-center gap-3 border-b border-border px-4 py-2 md:flex">
            <span className="flex-1 text-xs font-medium text-muted-foreground">Habit</span>
            <div className="flex gap-1.5">
              {week.map((d) => (
                <span key={d} className={cn("w-9 text-center text-[11px] tabular", d === today ? "font-semibold text-foreground" : "text-muted-foreground")}>
                  {formatWeekdayShort(d).slice(0, 2)}
                  <span className="block">{Number(d.slice(8))}</span>
                </span>
              ))}
            </div>
            <span className="w-8" />
          </div>
          <ul className="divide-y divide-border">
            {habits.map((h) => {
              const stats = habitStats(h.scheduleHistory, ci.datesFor(h.id), today);
              const open = expanded === h.id;
              return (
                <li key={h.id}>
                  <div className="flex items-center gap-3 px-3 py-2.5 sm:px-4">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-[var(--hls)] text-[var(--hl)] dark:bg-[var(--hds)] dark:text-[var(--hd)]" style={habitColorVars(h.color)}>
                      <HabitIconView icon={h.icon} className="size-4" />
                    </span>
                    <button type="button" onClick={() => setExpanded(open ? null : h.id)} className="min-w-0 flex-1 text-left" aria-expanded={open}>
                      <span className="flex items-center gap-1.5 text-[14.5px] font-medium">
                        <span className="truncate">{h.name}</span>
                        <ChevronDown className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
                      </span>
                      <span className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                        <span>{describeSchedule(h.schedule)}</span>
                        {stats.streak > 0 && <span className="tabular">{stats.streak} in a row</span>}
                        {stats.rate !== null && <span className="tabular">{stats.rate}% of scheduled days (4 wks)</span>}
                      </span>
                    </button>
                    {/* Phones: just today. Larger: the last 7 days. */}
                    <div className="md:hidden">
                      <CheckToggle
                        habit={h}
                        date={today}
                        done={ci.has(h.id, today)}
                        scheduled={isScheduled(h.scheduleHistory, today)}
                        onChange={(v) => ci.toggle(h.id, today, v)}
                        label={`${h.name} today: ${ci.has(h.id, today) ? "done" : "not done"}`}
                      />
                    </div>
                    <div className="hidden gap-1.5 md:flex">
                      {week.map((d) =>
                        d < (h.scheduleHistory[0]?.from ?? today) ? (
                          <span key={d} className="w-9" aria-hidden />
                        ) : (
                          <CheckToggle
                            key={d}
                            habit={h}
                            date={d}
                            done={ci.has(h.id, d)}
                            scheduled={isScheduled(h.scheduleHistory, d)}
                            onChange={(v) => ci.toggle(h.id, d, v)}
                          />
                        ),
                      )}
                    </div>
                    <HabitMenu habit={h} onEdit={() => setDialog({ mode: "edit", habit: h })} onArchive={() => archive(h, true)} onDelete={() => remove(h)} />
                  </div>
                  {open && <HabitHistory habit={h} has={(d) => ci.has(h.id, d)} today={today} from={from} />}
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {archived.length > 0 && (
        <section>
          <button
            type="button"
            onClick={() => setShowArchived((v) => !v)}
            aria-expanded={showArchived}
            className="flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground hover:text-foreground"
          >
            <ChevronDown className={cn("size-4 transition-transform", showArchived && "rotate-180")} />
            Archived ({archived.length})
          </button>
          {showArchived && (
            <Card className="mt-2 divide-y divide-border">
              {archived.map((h) => (
                <div key={h.id} className="flex items-center gap-3 px-4 py-2.5">
                  <HabitIconView icon={h.icon} className="size-4 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate text-[13px]">{h.name}</span>
                  <Button variant="ghost" size="sm" onClick={() => archive(h, false)}>
                    <ArchiveRestore /> Restore
                  </Button>
                  <Button variant="ghost" size="icon-sm" aria-label={`Delete ${h.name}`} onClick={() => remove(h)}>
                    <Trash2 />
                  </Button>
                </div>
              ))}
            </Card>
          )}
        </section>
      )}

      <HabitDialog state={dialog} onClose={() => setDialog(null)} />
    </div>
  );
}

function HabitMenu({ habit, onEdit, onArchive, onDelete }: { habit: Habit; onEdit: () => void; onArchive: () => void; onDelete: () => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={`Actions for ${habit.name}`}>
        <MoreHorizontal className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem onSelect={onEdit}>
          <Pencil /> Edit
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onArchive}>
          <Archive /> Archive
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem destructive onSelect={onDelete}>
          <Trash2 /> Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** 12-week history grid (weeks as columns, Mon–Sun rows). Read-only; check in from the row above. */
function HabitHistory({ habit, has, today, from }: { habit: Habit; has: (d: string) => boolean; today: ISODate; from: ISODate }) {
  const start = startOfWeek(from);
  const weeks = Array.from({ length: 12 }, (_, w) => addDays(start, w * 7)).filter((ws) => ws <= today);
  const first = habit.scheduleHistory[0]?.from ?? today;
  return (
    <div className="border-t border-border bg-background/40 px-4 py-3">
      <div className="flex items-start gap-3 overflow-x-auto">
        <div className="grid grid-rows-7 gap-1 pt-0 text-[10px] text-muted-foreground" aria-hidden>
          {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
            <span key={i} className="flex h-3.5 items-center">{d}</span>
          ))}
        </div>
        <div className="flex gap-1" role="img" aria-label={`${habit.name}: last 12 weeks of check-ins`}>
          {weeks.map((ws) => (
            <div key={ws} className="grid grid-rows-7 gap-1">
              {Array.from({ length: 7 }, (_, i) => addDays(ws, i)).map((d) => {
                const future = d > today || d < first;
                const done = !future && has(d);
                const scheduled = !future && isScheduled(habit.scheduleHistory, d);
                return (
                  <span
                    key={d}
                    title={`${formatDayMonth(d)}: ${future ? "—" : done ? "done" : scheduled ? "not done" : "not scheduled"}`}
                    style={habitColorVars(habit.color)}
                    className={cn(
                      "size-3.5 rounded-[3px]",
                      future ? "bg-transparent" : done ? "bg-[var(--hl)] dark:bg-[var(--hd)]" : scheduled ? "bg-muted ring-1 ring-inset ring-border" : "bg-muted/40",
                    )}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        Filled squares are days you checked in. Outlined squares are scheduled days without a check-in.
        {habit.notes ? ` · ${habit.notes}` : ""}
      </p>
    </div>
  );
}

/**
 * At-a-glance figures from real check-ins: today's progress, the longest
 * current streak and the average completion rate over four weeks.
 */
function HabitSummary({
  habits,
  today,
  doneToday,
  scheduledToday,
  datesFor,
}: {
  habits: Habit[];
  today: ISODate;
  doneToday: number;
  scheduledToday: number;
  datesFor: (id: string) => Set<string>;
}) {
  const stats = habits.map((h) => ({ h, s: habitStats(h.scheduleHistory, datesFor(h.id), today) }));
  const best = stats.reduce<(typeof stats)[number] | null>((a, b) => (!a || b.s.streak > a.s.streak ? b : a), null);
  const rates = stats.map((x) => x.s.rate).filter((r): r is number => r !== null);
  const avg = rates.length ? Math.round(rates.reduce((a, b) => a + b, 0) / rates.length) : null;
  const items = [
    { label: "Done today", value: scheduledToday ? `${doneToday}/${scheduledToday}` : "0", note: scheduledToday ? "Scheduled habits checked in" : "Nothing scheduled today" },
    { label: "Longest streak", value: String(best?.s.streak ?? 0), note: best && best.s.streak ? best.h.name : "Check in to start a streak" },
    { label: "Last 4 weeks", value: avg === null ? "–" : `${avg}%`, note: "Of scheduled days, on average" },
  ];
  return (
    <dl className="grid grid-cols-2 gap-density-gap sm:grid-cols-3" aria-label="Habits at a glance">
      {items.map((m) => (
        <div key={m.label} className="flex flex-col rounded-panel border border-border bg-card p-4 md:p-[calc(var(--density-pad)+4px)]">
          <dt className="order-2 mt-3 text-[14px] font-medium">{m.label}</dt>
          <dd className="text-metric order-1">{m.value}</dd>
          <dd className="order-3 truncate text-[12px] text-muted-foreground">{m.note}</dd>
        </div>
      ))}
    </dl>
  );
}
