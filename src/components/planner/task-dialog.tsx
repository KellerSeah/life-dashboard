"use client";

import * as React from "react";
import { ChevronDown, Flag, X } from "lucide-react";
import type { Priority, Task, TaskCategory } from "@/lib/db/schema";
import { createSubtask, createTask, deleteTask, listGoalOptions, listSubtasks, setTaskDone, updateTask } from "@/lib/actions/planner";
import { formatWeekRange, type ISODate } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { useSave } from "@/components/layout/save-status";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, useConfirm } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { PRIORITY_META, TaskCheckbox } from "./task-parts";
import { SEGMENTED } from "@/components/ui/misc";

/**
 * One editor for every task, wherever it's opened (planner, Tasks, My Day,
 * dashboard, command palette): tasks are a single canonical record.
 *
 * - "Plan for" is the day you intend to do it (planning date).
 * - "Due" is the deadline, optionally with a time. They're independent.
 * - Opened from the planner with no day, the task is "anytime" in that week.
 * - Goal (optional) links the task to a goal; the goal can count it as progress.
 * - Subtasks (one level, edit mode only) are loaded when the dialog opens and
 *   saved as you go; they're planned with their parent and have no dates.
 *
 * Design 2.0 (progressive disclosure): title, dates, priority and subtasks are
 * always visible; due time, category, goal and notes sit under "More details",
 * which opens by itself when any of them has a value and shows a summary when
 * closed. Closing it never clears a value. Dismissing with unsaved changes
 * (Escape, outside click, ×, Cancel) asks first. Phones get a full-height sheet
 * with the actions pinned to the bottom.
 */
export type TaskDialogState =
  | { mode: "create"; weekStart?: ISODate | null; day?: ISODate | null; categoryId?: string | null; deadline?: ISODate | null }
  | { mode: "edit"; task: Task }
  | null;

export function TaskDialog({
  state,
  onClose,
  categories,
  onSaved,
}: {
  state: TaskDialogState;
  onClose: () => void;
  categories: TaskCategory[];
  onSaved?: (task: Task) => void;
}) {
  const confirm = useConfirm();
  const dirty = React.useRef(false);
  React.useEffect(() => {
    if (!state) dirty.current = false;
  }, [state]);
  const requestClose = async () => {
    if (dirty.current) {
      const ok = await confirm({
        title: "Discard your changes?",
        description: "Your edits to this task haven't been saved.",
        confirmLabel: "Discard",
      });
      if (!ok) return;
    }
    dirty.current = false;
    onClose();
  };
  return (
    <Dialog open={!!state} onOpenChange={(o) => !o && requestClose()}>
      {state && (
        <DialogContent size="form" title={state.mode === "edit" ? "Edit task" : "New task"}>
          <TaskForm
            key={state.mode === "edit" ? state.task.id : "new"}
            state={state}
            categories={categories}
            onDirtyChange={(d) => {
              dirty.current = d;
            }}
            onDone={(t) => {
              dirty.current = false;
              onSaved?.(t);
              onClose();
            }}
            onCancel={requestClose}
          />
        </DialogContent>
      )}
    </Dialog>
  );
}

function TaskForm({
  state,
  categories,
  onDone,
  onCancel,
  onDirtyChange,
}: {
  state: NonNullable<TaskDialogState>;
  categories: TaskCategory[];
  onDone: (task: Task) => void;
  onCancel: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const save = useSave();
  const initial = state.mode === "edit" ? state.task : null;
  const create = state.mode === "create" ? state : null;
  /** Week an unscheduled task stays in (planner "anytime"); null = backlog. */
  const homeWeek = initial ? initial.weekStart : (create?.weekStart ?? null);

  const [title, setTitle] = React.useState(initial?.title ?? "");
  const [notes, setNotes] = React.useState(initial?.notes ?? "");
  const [day, setDay] = React.useState<string>(initial?.day ?? create?.day ?? "");
  const [deadline, setDeadline] = React.useState(initial?.deadline ?? create?.deadline ?? "");
  const [dueTime, setDueTime] = React.useState(initial?.dueTime ?? "");
  const [priority, setPriority] = React.useState<Priority>(initial?.priority ?? "medium");
  const [categoryId, setCategoryId] = React.useState<string>(initial?.categoryId ?? create?.categoryId ?? "");
  const [goalId, setGoalId] = React.useState<string>(initial?.goalId ?? "");
  // Goal choices load on open (none when the Goals module is off).
  const [goalOptions, setGoalOptions] = React.useState<{ id: string; title: string }[] | null>(null);
  React.useEffect(() => {
    let alive = true;
    listGoalOptions(initial?.goalId ?? null).then((r) => alive && setGoalOptions(r.ok ? r.data : []));
    return () => {
      alive = false;
    };
  }, [initial?.goalId]);
  const [error, setError] = React.useState<string>();
  const [busy, setBusy] = React.useState(false);

  // Unsaved-change tracking (subtasks save as you go, so they never count).
  const start = React.useRef({ title, notes, day, deadline, dueTime, priority, categoryId, goalId });
  const dirty =
    title !== start.current.title ||
    notes !== start.current.notes ||
    day !== start.current.day ||
    deadline !== start.current.deadline ||
    dueTime !== start.current.dueTime ||
    priority !== start.current.priority ||
    categoryId !== start.current.categoryId ||
    goalId !== start.current.goalId;
  React.useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  // "More details" opens by itself when any of its fields already has a value.
  const hasDetails = !!(dueTime || categoryId || goalId || notes.trim());
  const [showDetails, setShowDetails] = React.useState(hasDetails);
  const categoryName = categories.find((c) => c.id === categoryId)?.name;
  const goalName = goalOptions?.find((g) => g.id === goalId)?.title;
  const detailSummary = [
    dueTime && `Due at ${dueTime}`,
    categoryName,
    goalName && `Goal: ${goalName}`,
    notes.trim() && "Notes",
  ].filter(Boolean) as string[];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return setError("Enter a task name to continue.");
    if (dueTime && !deadline) return setError("Add a due date before a due time.");
    setError(undefined);
    setBusy(true);
    const input = {
      title,
      notes,
      weekStart: day ? null : homeWeek,
      day: day || null,
      deadline: deadline || null,
      dueTime: deadline ? dueTime || null : null,
      priority,
      categoryId: categoryId || null,
      // Only sent once the choices have loaded, so an unloaded picker never unlinks.
      ...(goalOptions ? { goalId: goalId || null } : {}),
    };
    const res = await save(() => (initial ? updateTask(initial.id, input) : createTask(input)));
    setBusy(false);
    if (res.ok) onDone(res.data);
    else setError(res.error);
  };

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <Field label="Title" htmlFor="task-title" error={error}>
        <Input
          id="task-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={200}
          autoFocus
          aria-invalid={!!error}
          placeholder="What needs doing?"
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Plan for"
          htmlFor="task-day"
          optional
          hint={!day && homeWeek ? `Anytime, ${formatWeekRange(homeWeek)}` : !day ? "Not planned yet" : undefined}
        >
          <Input id="task-day" type="date" value={day} onChange={(e) => setDay(e.target.value)} />
        </Field>
        <Field label="Due" htmlFor="task-deadline" optional>
          <Input id="task-deadline" type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
        </Field>
      </div>

      <Field label="Priority">
        <div role="radiogroup" aria-label="Priority" className={cn(SEGMENTED.list, "grid grid-cols-3")}>
          {(["low", "medium", "high"] as const).map((p) => (
            <button
              key={p}
              type="button"
              role="radio"
              aria-checked={priority === p}
              onClick={() => setPriority(p)}
              className={cn(SEGMENTED.item, "px-2", priority === p && SEGMENTED.active)}
            >
              <Flag className={cn("size-3", PRIORITY_META[p].className)} />
              {PRIORITY_META[p].label}
            </button>
          ))}
        </div>
      </Field>

      {initial && !initial.parentId && <Subtasks parent={initial} />}

      <div className="rounded-lg border border-border">
        <button
          type="button"
          onClick={() => setShowDetails((v) => !v)}
          aria-expanded={showDetails}
          aria-controls="task-details"
          className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-[13px] font-medium hover:bg-muted pointer-coarse:py-3"
        >
          <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform duration-[var(--duration-fast)]", !showDetails && "-rotate-90")} />
          More details
          {!showDetails && (
            <span className="ml-auto min-w-0 truncate text-xs font-normal text-secondary-foreground">
              {detailSummary.length ? detailSummary.join(" · ") : "Due time, category, goal, notes"}
            </span>
          )}
        </button>
        {showDetails && (
          <div id="task-details" className="space-y-4 border-t border-border px-3 pb-3 pt-3">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Due time" htmlFor="task-due-time" optional hint={!deadline ? "Set a due date first." : undefined}>
                <Input id="task-due-time" type="time" value={dueTime} disabled={!deadline} onChange={(e) => setDueTime(e.target.value)} />
              </Field>
              <Field label="Category" htmlFor="task-category" optional>
                <Select id="task-category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                  <option value="">No category</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            {goalOptions && goalOptions.length > 0 && (
              <Field label="Goal" htmlFor="task-goal" optional hint="Counts towards the goal if it measures progress by linked tasks.">
                <Select id="task-goal" value={goalId} onChange={(e) => setGoalId(e.target.value)}>
                  <option value="">No goal</option>
                  {goalOptions.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.title}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field label="Notes" htmlFor="task-notes" optional>
              <Textarea id="task-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={4000} rows={3} />
            </Field>
          </div>
        )}
      </div>

      {/* Pinned to the bottom of the sheet/dialog so Save stays reachable in long forms and above the keyboard. */}
      <DialogFooter className="sticky -bottom-4 -mx-4 mt-2 border-t border-border bg-popover px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:-bottom-5 sm:-mx-5 sm:px-5 sm:pb-3">
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" loading={busy} disabled={busy}>
          {initial ? "Save changes" : "Add task"}
        </Button>
      </DialogFooter>
    </form>
  );
}

/**
 * One level of subtasks, saved as you go. Completing the parent also
 * completes its open subtasks (server side); deleting the parent deletes them.
 */
function Subtasks({ parent }: { parent: Task }) {
  const save = useSave();
  const [items, setItems] = React.useState<Task[] | null>(null);
  React.useEffect(() => {
    let alive = true;
    listSubtasks(parent.id).then((r) => alive && setItems(r.ok ? r.data : []));
    return () => {
      alive = false;
    };
  }, [parent.id]);

  const done = items?.filter((t) => t.completedAt).length ?? 0;
  const toggle = (t: Task, v: boolean) => {
    setItems((l) => l?.map((x) => (x.id === t.id ? { ...x, completedAt: v ? new Date() : null } : x)) ?? l);
    save(() => setTaskDone(t.id, v));
  };
  const remove = (t: Task) => {
    setItems((l) => l?.filter((x) => x.id !== t.id) ?? l);
    save(() => deleteTask(t.id));
  };

  return (
    <div className="space-y-1.5">
      <p className="text-[13px] font-medium">
        Subtasks{" "}
        {items && items.length > 0 && (
          <span className="font-normal text-muted-foreground tabular">
            {done}/{items.length}
          </span>
        )}
      </p>
      {items === null ? (
        <p className="text-xs text-muted-foreground">Loading…</p>
      ) : (
        <ul className="space-y-0.5">
          {items.map((t) => (
            <li key={t.id} className="group flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-muted/70">
              <TaskCheckbox size="sm" checked={!!t.completedAt} onChange={(v) => toggle(t, v)} label={t.title} />
              <span className={cn("min-w-0 flex-1 text-[13px] [overflow-wrap:anywhere]", t.completedAt && "text-muted-foreground line-through")}>
                {t.title}
              </span>
              <button
                type="button"
                onClick={() => remove(t)}
                aria-label={`Delete subtask "${t.title}"`}
                className="rounded p-1 text-muted-foreground hover:text-destructive pointer-coarse:p-2"
              >
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {items !== null && <SubtaskInput onAdd={async (title) => {
        const res = await save(() => createSubtask(parent.id, title));
        if (res.ok) setItems((l) => [...(l ?? []), res.data]);
        return res.ok;
      }} />}
    </div>
  );
}

/**
 * A plain input (not a form: it sits inside the task form). Enter adds; it
 * never submits the task. It stays enabled while saving so focus isn't lost
 * and the next subtask can be typed straight away.
 */
function SubtaskInput({ onAdd }: { onAdd: (title: string) => Promise<boolean> }) {
  const [value, setValue] = React.useState("");
  const [pending, setPending] = React.useState(0);
  // Each Enter adds at once, even while an earlier one is still saving.
  const add = async () => {
    const t = value.trim();
    if (!t) return;
    setValue("");
    setPending((n) => n + 1);
    const ok = await onAdd(t);
    setPending((n) => n - 1);
    // On failure, give the words back unless something new was typed meanwhile.
    if (!ok) setValue((v) => v || t);
  };
  return (
    <Input
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          add();
        }
      }}
      maxLength={200}
      aria-busy={pending > 0}
      placeholder="Add a subtask and press Enter"
      aria-label="New subtask"
      className="h-8"
    />
  );
}
