"use client";

import * as React from "react";
import { toast } from "sonner";
import { BookOpen, Dumbbell, Link2, ListChecks, Plus, Sparkles, Star, Target, Trash2, X } from "lucide-react";
import type { Activity, Book, WeeklyItem, WeeklyReflection } from "@/lib/db/schema";
import {
  createActivity,
  createBook,
  createTaskFromWeeklyItem,
  createWeeklyItem,
  deleteActivity,
  deleteBook,
  deleteWeeklyItem,
  linkWeeklyItem,
  listGoalOptions,
  listWeekTaskOptions,
  saveReflection,
  setTaskDone,
  updateBook,
  updateWeeklyItem,
} from "@/lib/actions/planner";
import { formatWeekday, formatWeekdayShort, weekDays, type ISODate } from "@/lib/dates";
import { cn, percent, pluralize } from "@/lib/utils";
import { useSave } from "@/components/layout/save-status";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, useConfirm } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Badge, EmptyState, Progress } from "@/components/ui/misc";
import { QuickAdd, TaskCheckbox } from "./task-parts";

function useSynced<T>(value: T) {
  const [state, setState] = React.useState(value);
  React.useEffect(() => setState(value), [value]);
  return [state, setState] as const;
}

// ─── Priorities & goals ─────────────────────────────────────────────────────

export function WeeklyItemsCard({
  kind,
  items: initial,
  weekStart,
  compact,
}: {
  kind: "priority" | "goal";
  items: WeeklyItem[];
  weekStart: ISODate;
  compact?: boolean;
}) {
  const save = useSave();
  const [items, setItems] = useSynced(initial);
  const [editing, setEditing] = React.useState<string | null>(null);
  const [linking, setLinking] = React.useState<WeeklyItem | null>(null);
  // A linked task's completion is the item's state (one authoritative record).
  const isDone = (i: WeeklyItem) => (i.taskId ? !!i.linkedTaskDone : i.done);
  const done = items.filter(isDone).length;
  const isPriority = kind === "priority";

  const add = async (title: string) => {
    const res = await save(() => createWeeklyItem({ weekStart, kind, title }));
    if (res.ok) setItems((l) => [...l, res.data]);
    return res.ok;
  };

  const toggle = (item: WeeklyItem, value: boolean) => {
    if (item.taskId) {
      const taskId = item.taskId;
      setItems((l) => l.map((i) => (i.taskId === taskId ? { ...i, linkedTaskDone: value } : i)));
      save(() => setTaskDone(taskId, value));
      return;
    }
    setItems((l) => l.map((i) => (i.id === item.id ? { ...i, done: value } : i)));
    save(() => updateWeeklyItem(item.id, { done: value }));
  };

  const rename = (item: WeeklyItem, title: string) => {
    setEditing(null);
    const t = title.trim();
    if (!t || t === item.title) return;
    setItems((l) => l.map((i) => (i.id === item.id ? { ...i, title: t } : i)));
    save(() => updateWeeklyItem(item.id, { title: t }));
  };

  const remove = async (item: WeeklyItem) => {
    setItems((l) => l.filter((i) => i.id !== item.id));
    const res = await save(() => deleteWeeklyItem(item.id));
    if (res.ok)
      toast(`${isPriority ? "Priority" : "Goal"} removed`, {
        description: item.title,
        action: {
          label: "Undo",
          onClick: async () => {
            const r = await save(() => createWeeklyItem({ weekStart, kind, title: item.title }));
            if (r.ok && item.done) await save(() => updateWeeklyItem(r.data.id, { done: true }));
            if (r.ok && (item.taskId || item.goalId)) await save(() => linkWeeklyItem(r.data.id, { taskId: item.taskId, goalId: item.goalId }));
          },
        },
      });
  };

  const body = (
    <>
      {items.length === 0 ? (
        <p className="px-2 pb-1 text-xs leading-relaxed text-muted-foreground">
          {isPriority
            ? "What are the few things that would make this week a success?"
            : "Set measurable goals for the week — e.g. a number of sessions or a deliverable."}
        </p>
      ) : (
        <ul className="space-y-0.5">
          {items.map((item, idx) => (
            <li key={item.id} className="group flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-muted/70">
              {isPriority && (
                <span className="w-3 text-center font-display text-sm text-muted-foreground tabular">{idx + 1}</span>
              )}
              <TaskCheckbox checked={isDone(item)} onChange={(v) => toggle(item, v)} label={item.title} />
              {editing === item.id ? (
                <input
                  autoFocus
                  defaultValue={item.title}
                  maxLength={200}
                  aria-label="Edit title"
                  onBlur={(e) => rename(item, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                    if (e.key === "Escape") setEditing(null);
                  }}
                  className="h-7 min-w-0 flex-1 rounded-md border border-input bg-card px-2 text-[13.5px] focus:border-ring focus:outline-none focus:ring-3 focus:ring-ring/20"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => setEditing(item.id)}
                  className={cn(
                    "min-w-0 flex-1 text-left text-[13.5px] transition-colors [overflow-wrap:anywhere]",
                    isDone(item) && "text-muted-foreground line-through",
                  )}
                  title="Click to edit"
                >
                  {item.title}
                  {(item.taskId || item.goalId) && (
                    <span className="mt-0.5 flex flex-wrap gap-x-2 text-[11px] font-normal text-muted-foreground no-underline">
                      {item.taskId && (
                        <span className="flex items-center gap-0.5">
                          <ListChecks className="size-3" /> {item.linkedTaskTitle && item.linkedTaskTitle !== item.title ? item.linkedTaskTitle : "Task"}
                        </span>
                      )}
                      {item.goalId && item.linkedGoalTitle && (
                        <span className="flex items-center gap-0.5">
                          <Target className="size-3" /> {item.linkedGoalTitle}
                        </span>
                      )}
                    </span>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={() => setLinking(item)}
                aria-label={`Link "${item.title}" to a task or goal`}
                className="rounded p-0.5 text-muted-foreground opacity-100 hover:text-foreground lg:opacity-0 lg:group-hover:opacity-100 pointer-coarse:p-2"
              >
                <Link2 className="size-3.5" />
              </button>
              <button
                type="button"
                onClick={() => remove(item)}
                aria-label={`Remove "${item.title}"`}
                className="rounded p-0.5 text-muted-foreground opacity-100 hover:text-destructive lg:opacity-0 lg:group-hover:opacity-100"
              >
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {isPriority && items.length > 3 && (
        <p className="px-2 pt-1 text-[11px] text-muted-foreground">Tip: three priorities keeps the week focused.</p>
      )}
      <div className="mt-1">
        <QuickAdd placeholder={isPriority ? "Add a priority…" : "Add a weekly goal…"} onAdd={add} />
      </div>
      <LinkDialog
        item={linking}
        weekStart={weekStart}
        onClose={() => setLinking(null)}
        onLinked={(patch) => setItems((l) => l.map((i) => (i.id === linking?.id ? { ...i, ...patch } : i)))}
      />
    </>
  );

  if (compact) return body;

  return (
    <Card>
      <CardHeader
        icon={isPriority ? <Star /> : <Target />}
        title={isPriority ? "Weekly priorities" : "Weekly goals"}
        description={items.length ? `${done} of ${items.length} done` : undefined}
      />
      <CardBody className="pt-3">{body}</CardBody>
    </Card>
  );
}

/**
 * Links a weekly item to a task of that week and/or an active goal. The item
 * keeps its own words. "Create a task" makes a real task from it on request
 * (nothing is ever converted automatically).
 */
function LinkDialog({
  item,
  weekStart,
  onClose,
  onLinked,
}: {
  item: WeeklyItem | null;
  weekStart: ISODate;
  onClose: () => void;
  onLinked: (patch: Partial<WeeklyItem>) => void;
}) {
  const save = useSave();
  const [taskOptions, setTaskOptions] = React.useState<{ id: string; title: string; done: boolean }[] | null>(null);
  const [goalOptions, setGoalOptions] = React.useState<{ id: string; title: string }[] | null>(null);
  const [taskId, setTaskId] = React.useState("");
  const [goalId, setGoalId] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (!item) return;
    setTaskId(item.taskId ?? "");
    setGoalId(item.goalId ?? "");
    setTaskOptions(null);
    setGoalOptions(null);
    let alive = true;
    listWeekTaskOptions(weekStart).then((r) => alive && setTaskOptions(r.ok ? r.data : []));
    listGoalOptions(item.goalId).then((r) => alive && setGoalOptions(r.ok ? r.data : []));
    return () => {
      alive = false;
    };
  }, [item, weekStart]);

  if (!item) return null;
  const ready = taskOptions !== null && goalOptions !== null;
  const submit = async () => {
    setBusy(true);
    const res = await save(() => linkWeeklyItem(item.id, { taskId: taskId || null, goalId: goalId || null }));
    setBusy(false);
    if (res.ok) {
      const t = taskOptions?.find((o) => o.id === taskId);
      const g = goalOptions?.find((o) => o.id === goalId);
      onLinked({ taskId: taskId || null, goalId: goalId || null, linkedTaskTitle: t?.title ?? null, linkedTaskDone: t?.done ?? null, linkedGoalTitle: g?.title ?? null });
      onClose();
    }
  };
  const makeTask = async () => {
    setBusy(true);
    const res = await save(() => createTaskFromWeeklyItem(item.id), { success: "Task created and linked" });
    setBusy(false);
    if (res.ok) {
      onLinked({ taskId: res.data.id, linkedTaskTitle: res.data.title, linkedTaskDone: !!res.data.completedAt });
      onClose();
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Link to a task or goal" description={item.title}>
        {!ready ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : (
          <div className="space-y-4">
            <Field label="Task this week" htmlFor="link-task" optional hint="Ticking either one ticks both: it's the same task.">
              <Select id="link-task" value={taskId} onChange={(e) => setTaskId(e.target.value)}>
                <option value="">No task</option>
                {taskOptions!.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.done ? "✓ " : ""}
                    {t.title}
                  </option>
                ))}
              </Select>
            </Field>
            {goalOptions!.length > 0 && (
              <Field label="Goal" htmlFor="link-goal" optional>
                <Select id="link-goal" value={goalId} onChange={(e) => setGoalId(e.target.value)}>
                  <option value="">No goal</option>
                  {goalOptions!.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.title}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            {!item.taskId && (
              <p className="text-xs text-muted-foreground">
                No matching task?{" "}
                <button type="button" className="font-medium text-foreground underline underline-offset-2" onClick={makeTask} disabled={busy}>
                  Create a task from this {item.kind === "priority" ? "priority" : "goal"}
                </button>{" "}
                (it keeps these words and is planned for this week).
              </p>
            )}
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" onClick={submit} loading={busy} disabled={!ready}>
            Save links
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Activities ─────────────────────────────────────────────────────────────

const ACTIVITY_SUGGESTIONS = ["Gym", "Run", "Swim", "Cycling", "Yoga", "Sport", "Walk", "Photo walk", "Shoot"];

export function ActivitiesCard({
  activities: initial,
  weekStart,
  today,
  knownTypes,
}: {
  activities: Activity[];
  weekStart: ISODate;
  today: ISODate;
  knownTypes: string[];
}) {
  const save = useSave();
  const [list, setList] = useSynced(initial);
  const days = weekDays(weekStart);
  const defaultDay = days.includes(today) ? today : weekStart;
  const [type, setType] = React.useState(knownTypes[0] ?? "Gym");
  const [date, setDate] = React.useState(defaultDay);
  const [duration, setDuration] = React.useState("");
  const [error, setError] = React.useState<string>();
  const [busy, setBusy] = React.useState(false);

  const summary = React.useMemo(() => {
    const m = new Map<string, { count: number; minutes: number }>();
    for (const a of list) {
      const s = m.get(a.type) ?? { count: 0, minutes: 0 };
      s.count += 1;
      s.minutes += a.durationMin ?? 0;
      m.set(a.type, s);
    }
    return [...m.entries()].sort((a, b) => b[1].count - a[1].count);
  }, [list]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const mins = duration ? Number(duration) : null;
    if (!type.trim()) return setError("What did you do?");
    if (mins !== null && (!Number.isInteger(mins) || mins < 1)) return setError("Duration must be whole minutes.");
    setError(undefined);
    setBusy(true);
    const res = await save(() => createActivity({ type: type.trim(), date, durationMin: mins }));
    setBusy(false);
    if (res.ok) {
      setList((l) => [...l, res.data].sort((a, b) => (a.date < b.date ? -1 : 1)));
      setDuration("");
    }
  };

  const remove = async (a: Activity) => {
    setList((l) => l.filter((x) => x.id !== a.id));
    const res = await save(() => deleteActivity(a.id));
    if (res.ok)
      toast("Activity removed", {
        action: {
          label: "Undo",
          onClick: () => save(() => createActivity({ type: a.type, date: a.date, durationMin: a.durationMin, notes: a.notes })),
        },
      });
  };

  const suggestions = [...new Set([...knownTypes, ...ACTIVITY_SUGGESTIONS])];

  return (
    <Card>
      <CardHeader
        icon={<Dumbbell />}
        title="Activities"
        description={list.length ? `${pluralize(list.length, "session")} this week` : "Gym sessions and more"}
      />
      <CardBody className="space-y-4 pt-3">
        {summary.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {summary.map(([t, s]) => (
              <span key={t} className="rounded-lg bg-muted px-2.5 py-1 text-xs">
                <span className="font-medium">{t}</span>
                <span className="text-muted-foreground"> × {s.count}{s.minutes ? ` · ${s.minutes} min` : ""}</span>
              </span>
            ))}
          </div>
        )}

        {/* Week strip: dots per day */}
        <div className="grid grid-cols-7 gap-1">
          {days.map((d) => {
            const n = list.filter((a) => a.date === d).length;
            return (
              <div key={d} className="flex flex-col items-center gap-1">
                <span className={cn("text-[10px] uppercase tracking-wide text-muted-foreground", d === today && "font-semibold text-accent")}>
                  {formatWeekdayShort(d).slice(0, 2)}
                </span>
                <span
                  className={cn(
                    "flex size-7 items-center justify-center rounded-full text-[11px] font-medium tabular transition-colors",
                    n ? "bg-success text-white" : "bg-muted text-muted-foreground/50",
                  )}
                  title={`${formatWeekday(d)}: ${pluralize(n, "activity", "activities")}`}
                >
                  {n || "·"}
                </span>
              </div>
            );
          })}
        </div>

        {list.length > 0 && (
          <ul className="space-y-0.5">
            {list.map((a) => (
              <li key={a.id} className="group flex items-center gap-2 rounded-lg px-2 py-1 text-[13px] hover:bg-muted/70">
                <span className="w-9 text-xs text-muted-foreground">{formatWeekdayShort(a.date)}</span>
                <span className="min-w-0 flex-1 truncate">{a.type}</span>
                {a.durationMin && <span className="text-xs text-muted-foreground tabular">{a.durationMin} min</span>}
                <button
                  type="button"
                  onClick={() => remove(a)}
                  aria-label={`Remove ${a.type} on ${formatWeekday(a.date)}`}
                  className="rounded p-0.5 text-muted-foreground hover:text-destructive lg:opacity-0 lg:group-hover:opacity-100"
                >
                  <X className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}

        <form onSubmit={add} className="space-y-2 rounded-lg bg-muted/50 p-2.5">
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <Input
              value={type}
              onChange={(e) => setType(e.target.value)}
              list="activity-types"
              maxLength={60}
              aria-label="Activity"
              placeholder="Activity"
              className="h-8"
            />
            <Input
              value={duration}
              onChange={(e) => setDuration(e.target.value.replace(/\D/g, ""))}
              inputMode="numeric"
              aria-label="Duration in minutes (optional)"
              placeholder="min"
              className="h-8 w-16"
            />
            <datalist id="activity-types">
              {suggestions.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </div>
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <Select value={date} onChange={(e) => setDate(e.target.value)} aria-label="Day" className="h-8 text-[13px]">
              {days.map((d) => (
                <option key={d} value={d}>
                  {formatWeekday(d)}
                </option>
              ))}
            </Select>
            <Button type="submit" size="sm" loading={busy}>
              <Plus /> Log
            </Button>
          </div>
          {error && <p className="text-xs text-destructive">{error}</p>}
        </form>
      </CardBody>
    </Card>
  );
}

// ─── Currently reading ──────────────────────────────────────────────────────

export function ReadingCard({ books: initial, today }: { books: Book[]; today: ISODate }) {
  const [books, setBooks] = useSynced(initial);
  const [dialog, setDialog] = React.useState<{ book?: Book } | null>(null);

  return (
    <Card>
      <CardHeader
        icon={<BookOpen />}
        title="Currently reading"
        action={
          <Button size="icon-sm" variant="ghost" onClick={() => setDialog({})} aria-label="Add a book">
            <Plus />
          </Button>
        }
      />
      <CardBody className="pt-3">
        {books.length === 0 ? (
          <EmptyState
            compact
            icon={<BookOpen />}
            title="No books in progress"
            description="Add what you're reading to track your progress."
            action={
              <Button size="sm" variant="outline" onClick={() => setDialog({})}>
                <Plus /> Add a book
              </Button>
            }
          />
        ) : (
          <ul className="space-y-3">
            {books.map((b) => {
              const pct = b.totalPages ? percent(b.currentPage ?? 0, b.totalPages) : null;
              return (
                <li key={b.id}>
                  <button
                    type="button"
                    onClick={() => setDialog({ book: b })}
                    className="w-full rounded-lg p-2 text-left transition-colors hover:bg-muted/70"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="min-w-0 truncate text-[13.5px] font-medium">{b.title}</span>
                      {pct !== null && <span className="text-xs text-muted-foreground tabular">{pct}%</span>}
                    </div>
                    {b.author && <p className="truncate text-xs text-muted-foreground">{b.author}</p>}
                    {pct !== null && (
                      <>
                        <Progress value={pct} className="mt-2" />
                        <p className="mt-1 text-[11px] text-muted-foreground tabular">
                          Page {b.currentPage ?? 0} of {b.totalPages}
                        </p>
                      </>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </CardBody>
      <BookDialog
        state={dialog}
        today={today}
        onClose={() => setDialog(null)}
        onCreated={(b) => setBooks((l) => [b, ...l])}
        onRemoved={(id) => setBooks((l) => l.filter((b) => b.id !== id))}
      />
    </Card>
  );
}

function BookDialog({
  state,
  today,
  onClose,
  onCreated,
  onRemoved,
}: {
  state: { book?: Book } | null;
  today: ISODate;
  onClose: () => void;
  onCreated: (b: Book) => void;
  onRemoved: (id: string) => void;
}) {
  const save = useSave();
  const confirm = useConfirm();
  const book = state?.book;
  const [form, setForm] = React.useState({ title: "", author: "", currentPage: "", totalPages: "", status: "reading" });
  const [error, setError] = React.useState<string>();
  const [formError, setFormError] = React.useState<string>();
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (!state) return;
    setError(undefined);
    setFormError(undefined);
    setForm({
      title: book?.title ?? "",
      author: book?.author ?? "",
      currentPage: book?.currentPage?.toString() ?? "",
      totalPages: book?.totalPages?.toString() ?? "",
      status: book?.status ?? "reading",
    });
  }, [state, book]);

  const num = (v: string) => (v === "" ? null : Number(v));
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [k]: k.endsWith("Page") || k === "totalPages" ? e.target.value.replace(/\D/g, "") : e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(undefined);
    setFormError(undefined);
    if (!form.title.trim()) return setError("Title is required.");
    const input = {
      title: form.title,
      author: form.author,
      currentPage: num(form.currentPage),
      totalPages: num(form.totalPages),
      status: form.status as "reading" | "completed" | "want",
      today,
    };
    setBusy(true);
    const res = book
      ? await save(() => updateBook(book.id, input), { success: input.status === "completed" ? "Marked as finished" : undefined })
      : await save(() => createBook(input));
    setBusy(false);
    if (!res.ok) return setFormError(res.error);
    if (!book && res.data) onCreated(res.data as Book);
    onClose();
  };

  const remove = async () => {
    if (!book) return;
    const ok = await confirm({ title: `Delete "${book.title}"?`, description: "The book and its progress will be permanently deleted." });
    if (!ok) return;
    const res = await save(() => deleteBook(book.id));
    if (res.ok) {
      onRemoved(book.id);
      onClose();
    }
  };

  return (
    <Dialog open={!!state} onOpenChange={(o) => !o && onClose()}>
      {state && (
        <DialogContent title={book ? "Update book" : "Add a book"} description={book ? undefined : "The full library arrives in a later phase; books you add now will carry over."}>
          <form onSubmit={submit} className="space-y-4" noValidate>
            <Field label="Title" htmlFor="book-title" error={error}>
              <Input id="book-title" value={form.title} onChange={set("title")} maxLength={300} autoFocus aria-invalid={!!error} />
            </Field>
            <Field label="Author" htmlFor="book-author" optional>
              <Input id="book-author" value={form.author} onChange={set("author")} maxLength={200} />
            </Field>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Current page" htmlFor="book-current" optional>
                <Input id="book-current" inputMode="numeric" value={form.currentPage} onChange={set("currentPage")} />
              </Field>
              <Field label="Total pages" htmlFor="book-total" optional>
                <Input id="book-total" inputMode="numeric" value={form.totalPages} onChange={set("totalPages")} />
              </Field>
            </div>
            <Field label="Status" htmlFor="book-status">
              <Select id="book-status" value={form.status} onChange={set("status")}>
                <option value="reading">Currently reading</option>
                <option value="completed">Finished</option>
                <option value="want">Want to read</option>
              </Select>
            </Field>
            {formError && (
              <p role="alert" className="rounded-lg bg-destructive-soft px-3 py-2 text-[13px] text-destructive">
                {formError}
              </p>
            )}
            <DialogFooter className="sm:justify-between">
              {book ? (
                <Button type="button" variant="ghost" className="text-destructive hover:bg-destructive-soft hover:text-destructive" onClick={remove}>
                  <Trash2 /> Delete
                </Button>
              ) : (
                <span />
              )}
              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <Button type="button" variant="ghost" onClick={onClose}>
                  Cancel
                </Button>
                <Button type="submit" loading={busy}>
                  {book ? "Save" : "Add book"}
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      )}
    </Dialog>
  );
}

// ─── Weekly reflection (autosaves) ──────────────────────────────────────────

const PROMPTS = [
  { key: "wentWell", label: "What went well this week?" },
  { key: "improve", label: "What could I have done better?" },
  { key: "learned", label: "What did I learn?" },
  { key: "grateful", label: "What am I grateful for?" },
  { key: "nextFocus", label: "What should I focus on next week?" },
] as const;

type ReflectionFields = Record<(typeof PROMPTS)[number]["key"], string> & { rating: number | null };

export function ReflectionCard({ reflection, weekStart }: { reflection: WeeklyReflection | null; weekStart: ISODate }) {
  const save = useSave();
  const [values, setValues] = React.useState<ReflectionFields>(() => ({
    wentWell: reflection?.wentWell ?? "",
    improve: reflection?.improve ?? "",
    learned: reflection?.learned ?? "",
    grateful: reflection?.grateful ?? "",
    nextFocus: reflection?.nextFocus ?? "",
    rating: reflection?.rating ?? null,
  }));
  const latest = React.useRef(values);
  const timer = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  const dirty = React.useRef(false);

  const flush = React.useCallback(() => {
    clearTimeout(timer.current);
    if (!dirty.current) return;
    dirty.current = false;
    save(() => saveReflection({ weekStart, ...latest.current }));
  }, [save, weekStart]);

  // Save pending edits when leaving the page or switching weeks.
  React.useEffect(() => () => flush(), [flush]);

  const update = (patch: Partial<ReflectionFields>, immediate = false) => {
    const next = { ...latest.current, ...patch };
    latest.current = next;
    setValues(next);
    dirty.current = true;
    clearTimeout(timer.current);
    if (immediate) flush();
    else timer.current = setTimeout(flush, 900);
  };

  const answered = PROMPTS.filter((p) => values[p.key].trim()).length;

  return (
    <Card>
      <CardHeader
        icon={<Sparkles />}
        title="Weekly reflection"
        description="Saves automatically as you write"
        action={answered > 0 ? <Badge tone="accent">{answered}/5</Badge> : undefined}
      />
      <CardBody className="space-y-4 pt-4">
        <div>
          <p className="mb-2 text-[13px] font-medium">How was this week overall?</p>
          <div className="flex gap-1.5" role="radiogroup" aria-label="Week rating">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={values.rating === n}
                aria-label={`${n} out of 5`}
                onClick={() => update({ rating: values.rating === n ? null : n }, true)}
                className={cn(
                  "flex size-9 items-center justify-center rounded-lg border text-sm font-medium transition-all",
                  values.rating !== null && n <= values.rating
                    ? "border-accent bg-accent-soft text-accent"
                    : "border-border text-muted-foreground hover:border-accent/50",
                )}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {PROMPTS.map((p, i) => (
            <Field key={p.key} label={p.label} htmlFor={`refl-${p.key}`} className={cn(i === PROMPTS.length - 1 && "md:col-span-2")}>
              <Textarea
                id={`refl-${p.key}`}
                value={values[p.key]}
                onChange={(e) => update({ [p.key]: e.target.value } as Partial<ReflectionFields>)}
                onBlur={flush}
                maxLength={5000}
                rows={3}
              />
            </Field>
          ))}
        </div>
      </CardBody>
    </Card>
  );
}
