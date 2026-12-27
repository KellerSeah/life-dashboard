"use client";

import * as React from "react";
import { toast } from "sonner";
import {
  ArrowRight,
  CalendarClock,
  CalendarDays,
  Flag,
  ListChecks,
  Target,
  MoreHorizontal,
  Pencil,
  Trash2,
} from "lucide-react";
import type { Priority, Task, TaskCategory } from "@/lib/db/schema";
import {
  createTask,
  deleteTask,
  moveTaskToDay,
  moveTaskToNextWeek,
  restoreSubtasks,
  setTaskDone,
} from "@/lib/actions/planner";
import type { TaskInput } from "@/lib/schemas";
import { formatWeekdayShort, relativeDayLabel, weekDays, type ISODate } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { useSave } from "@/components/layout/save-status";
import { Badge } from "@/components/ui/misc";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/misc";

export const PRIORITY_META: Record<Priority, { label: string; className: string; rank: number }> = {
  high: { label: "High", className: "text-destructive", rank: 0 },
  medium: { label: "Medium", className: "text-warning", rank: 1 },
  low: { label: "Low", className: "text-muted-foreground", rank: 2 },
};

export type SortMode = "manual" | "priority" | "deadline";

/** Open tasks first, then completed; within each group by the chosen sort. */
export function sortTasks(list: Task[], mode: SortMode): Task[] {
  return [...list].sort((a, b) => {
    const doneDiff = Number(!!a.completedAt) - Number(!!b.completedAt);
    if (doneDiff) return doneDiff;
    if (mode === "priority") {
      const p = PRIORITY_META[a.priority].rank - PRIORITY_META[b.priority].rank;
      if (p) return p;
    }
    if (mode === "deadline") {
      if (a.deadline !== b.deadline) {
        if (!a.deadline) return 1;
        if (!b.deadline) return -1;
        return a.deadline < b.deadline ? -1 : 1;
      }
    }
    return a.sortOrder - b.sortOrder;
  });
}

export const taskToInput = (t: Task): TaskInput => ({
  title: t.title,
  notes: t.notes,
  weekStart: t.weekStart,
  day: t.day,
  deadline: t.deadline,
  dueTime: t.dueTime,
  priority: t.priority,
  categoryId: t.categoryId,
  goalId: t.goalId,
});

/**
 * Optimistic task mutations shared by the planner and the overview. Local
 * state updates instantly; the server result (via revalidation) then becomes
 * the source of truth again.
 */
export function useTaskActions(setTasks: React.Dispatch<React.SetStateAction<Task[]>>) {
  const save = useSave();

  const toggle = React.useCallback(
    (task: Task, done: boolean) => {
      setTasks((list) => list.map((t) => (t.id === task.id ? { ...t, completedAt: done ? new Date() : null } : t)));
      return save(() => setTaskDone(task.id, done));
    },
    [save, setTasks],
  );

  const remove = React.useCallback(
    async (task: Task) => {
      setTasks((list) => list.filter((t) => t.id !== task.id));
      const res = await save(() => deleteTask(task.id));
      if (res.ok) {
        toast("Task deleted", {
          description: task.title,
          action: {
            label: "Undo",
            onClick: async () => {
              const restored = await save(() => createTask(taskToInput(task)));
              if (!restored.ok) return;
              // Subtasks first (one save), so completing the parent can't tick them all.
              const subs = res.data.subtasks.map((st) => ({ title: st.title, done: !!st.completedAt }));
              if (subs.length) await save(() => restoreSubtasks(restored.data.id, subs));
              if (task.completedAt) await save(() => setTaskDone(restored.data.id, true));
            },
          },
        });
      }
    },
    [save, setTasks],
  );

  const nextWeek = React.useCallback(
    async (task: Task) => {
      setTasks((list) => list.filter((t) => t.id !== task.id));
      await save(() => moveTaskToNextWeek(task.id), { success: "Moved to next week" });
    },
    [save, setTasks],
  );

  const moveToDay = React.useCallback(
    (task: Task, day: ISODate | null) => {
      if (task.day === day) return;
      setTasks((list) => list.map((t) => (t.id === task.id ? { ...t, day } : t)));
      // Planner tasks always belong to a week (they're loaded by week).
      return save(() => moveTaskToDay(task.id, task.weekStart as ISODate, day));
    },
    [save, setTasks],
  );

  return { toggle, remove, nextWeek, moveToDay };
}

// ─── Checkbox with completion animation ────────────────────────────────────

export function TaskCheckbox({
  checked,
  onChange,
  label,
  color,
  size = "md",
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  color?: string;
  size?: "sm" | "md" | "lg";
}) {
  const [burst, setBurst] = React.useState(0);
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={checked ? `Mark "${label}" as not done` : `Mark "${label}" as done`}
      onClick={(e) => {
        e.stopPropagation();
        if (!checked) setBurst((b) => b + 1);
        onChange(!checked);
      }}
      className={cn(
        // The visible circle stays small; ::after widens the hit area to ≥28px (44px on touch screens).
        "relative flex shrink-0 items-center justify-center rounded-full border-[1.5px] transition-colors duration-200 after:absolute after:-inset-1.5 after:content-[''] pointer-coarse:after:-inset-3.5",
        size === "sm" ? "size-4" : size === "lg" ? "size-5" : "size-[18px]",
        checked ? "border-transparent bg-primary" : "border-input hover:border-foreground bg-transparent",
      )}
      style={!checked && color ? { borderColor: color } : undefined}
    >
      {burst > 0 && checked && (
        <span key={burst} aria-hidden className="absolute inset-0 rounded-full bg-foreground/30 animate-burst" />
      )}
      {checked && (
        <svg key={`c${burst}`} viewBox="0 0 16 16" className="size-[11px] animate-pop text-primary-foreground" fill="none">
          <path
            d="M3.5 8.5l3 3 6-7"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="check-draw"
          />
        </svg>
      )}
    </button>
  );
}

// ─── Task row ───────────────────────────────────────────────────────────────

export function TaskItem({
  task,
  category,
  today,
  showDay,
  onToggle,
  onEdit,
  onDelete,
  onNextWeek,
  onMoveToDay,
  draggable,
  showPlan,
  menuExtra,
}: {
  task: Task;
  category?: TaskCategory;
  today: ISODate;
  showDay?: boolean;
  /** Show the planned date (outside the planner's week context). */
  showPlan?: boolean;
  /** Extra menu items (e.g. "Add to My Day"). */
  menuExtra?: React.ReactNode;
  onToggle: (done: boolean) => void;
  onEdit: () => void;
  onDelete: () => void;
  onNextWeek?: () => void;
  onMoveToDay?: (day: ISODate | null) => void;
  draggable?: boolean;
}) {
  const done = !!task.completedAt;
  const overdue = !done && task.deadline && task.deadline < today;

  return (
    <div
      draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer.setData("text/task-id", task.id);
        e.dataTransfer.effectAllowed = "move";
      }}
      className={cn(
        "group relative flex items-start gap-3 px-2 py-2.5 transition-[background,opacity] duration-300 hover:bg-muted/50",
        draggable && "cursor-grab active:cursor-grabbing",
      )}
    >
      <div className="pt-[1px]">
        <TaskCheckbox size="lg" checked={done} onChange={onToggle} label={task.title} />
      </div>
      <button type="button" onClick={onEdit} className="min-w-0 flex-1 text-left">
        <span
          className={cn(
            "block text-[14px] font-medium leading-snug transition-colors duration-300 [overflow-wrap:anywhere]",
            done && "text-muted-foreground line-through decoration-muted-foreground/50",
          )}
        >
          {task.title}
        </span>
        {(category || task.deadline || task.priority !== "medium" || showDay || (showPlan && task.day) || !!task.subtaskTotal || task.goalId) && (
          <span className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] text-muted-foreground">
            {task.priority !== "medium" && (
              <span className={cn("flex items-center gap-0.5", PRIORITY_META[task.priority].className)}>
                <Flag className="size-3" />
                {PRIORITY_META[task.priority].label}
              </span>
            )}
            {category && (
              <span className="flex items-center gap-1">
                <span className="size-1.5 rounded-full" style={{ background: category.color }} />
                {category.name}
              </span>
            )}
            {!!task.subtaskTotal && (
              <span className="flex items-center gap-0.5 tabular" aria-label={`${task.subtaskDone ?? 0} of ${task.subtaskTotal} subtasks done`}>
                <ListChecks className="size-3" />
                {task.subtaskDone ?? 0}/{task.subtaskTotal}
              </span>
            )}
            {task.goalId && (
              <span className="flex items-center" aria-label="Linked to a goal" title="Linked to a goal">
                <Target className="size-3" />
              </span>
            )}
            {showDay && (
              <span className="flex items-center gap-0.5">
                <CalendarDays className="size-3" />
                {task.day ? formatWeekdayShort(task.day) : "Anytime"}
              </span>
            )}
            {showPlan && task.day && (
              <span className="flex items-center gap-0.5">
                <CalendarDays className="size-3" />
                {task.day === today ? "Planned today" : `Planned ${relativeDayLabel(task.day, today).toLowerCase()}`}
              </span>
            )}
            {task.deadline && !done && (
              <Badge tone={overdue ? "destructive" : task.deadline === today ? "warning" : "neutral"}>
                <CalendarClock className="size-3" />
                {overdue ? "Overdue · " : "Due "}
                {overdue ? relativeDayLabel(task.deadline, today).replace(" overdue", "") : relativeDayLabel(task.deadline, today).toLowerCase()}
                {task.dueTime ? ` ${task.dueTime}` : ""}
              </Badge>
            )}
          </span>
        )}
      </button>

      <DropdownMenu>
        <DropdownMenuTrigger
          className="rounded-md p-1 text-muted-foreground opacity-100 transition-opacity hover:bg-subtle hover:text-foreground focus-visible:opacity-100 data-[state=open]:opacity-100 lg:opacity-0 lg:group-hover:opacity-100"
          aria-label={`Actions for "${task.title}"`}
        >
          <MoreHorizontal className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem onSelect={onEdit}>
            <Pencil /> Edit
          </DropdownMenuItem>
          {onMoveToDay && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Move to</DropdownMenuLabel>
              <div className="grid grid-cols-4 gap-0.5 px-1 pb-1">
                {weekDays(task.weekStart as ISODate).map((d) => (
                  <DropdownMenuItem
                    key={d}
                    onSelect={() => onMoveToDay(d)}
                    className={cn("justify-center px-1 text-xs", task.day === d && "bg-muted font-medium")}
                  >
                    {formatWeekdayShort(d)}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuItem
                  onSelect={() => onMoveToDay(null)}
                  className={cn("justify-center px-1 text-xs", task.day === null && "bg-muted font-medium")}
                >
                  Any
                </DropdownMenuItem>
              </div>
            </>
          )}
          {menuExtra}
          {onNextWeek && !done && (
            <DropdownMenuItem onSelect={onNextWeek}>
              <ArrowRight /> Move to next week
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem destructive onSelect={onDelete}>
            <Trash2 /> Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

// ─── Compact row (dashboard widgets, Design 2.0 Hybrid) ────────────────────

/**
 * A task as one calm row: checkbox, title, one line of metadata, and on the
 * right a high-priority flag and the due time. Separators come from the
 * parent list (`divide-y`), not a box per record. Same actions as TaskItem.
 */
export function TaskRow({
  task,
  category,
  today,
  onToggle,
  onEdit,
  onDelete,
}: {
  task: Task;
  category?: TaskCategory;
  today: ISODate;
  onToggle: (done: boolean) => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const done = !!task.completedAt;
  const overdue = !done && !!task.deadline && task.deadline < today;
  const meta = [
    category?.name,
    task.subtaskTotal ? `${task.subtaskDone ?? 0}/${task.subtaskTotal} subtasks` : null,
    task.deadline && !done ? (overdue ? "Overdue" : task.deadline === today ? "Due today" : `Due ${relativeDayLabel(task.deadline, today).toLowerCase()}`) : null,
  ].filter(Boolean);
  return (
    <div className="group flex items-center gap-3 py-2.5">
      <TaskCheckbox size="lg" checked={done} onChange={onToggle} label={task.title} />
      <button type="button" onClick={onEdit} className="min-w-0 flex-1 rounded-sm text-left">
        <span className={cn("block truncate text-[14px] font-medium leading-snug", done && "text-muted-foreground line-through decoration-muted-foreground/50")}>
          {task.title}
        </span>
        {meta.length > 0 && (
          <span className={cn("mt-0.5 block truncate text-[12px] text-muted-foreground", overdue && "text-destructive")}>{meta.join(" · ")}</span>
        )}
      </button>
      <div className="flex shrink-0 flex-col items-end gap-1">
        {task.priority === "high" && !done && (
          <Flag className="size-3.5 fill-current text-destructive" aria-label="High priority" />
        )}
        {task.dueTime && <span className="text-[12px] text-muted-foreground tabular">{task.dueTime}</span>}
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger
          className="rounded-md p-1 text-muted-foreground hover:bg-subtle hover:text-foreground focus-visible:opacity-100 data-[state=open]:opacity-100 lg:opacity-0 lg:group-hover:opacity-100"
          aria-label={`Actions for "${task.title}"`}
        >
          <MoreHorizontal className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem onSelect={onEdit}>
            <Pencil /> Edit
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem destructive onSelect={onDelete}>
            <Trash2 /> Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

// ─── Inline quick add ───────────────────────────────────────────────────────

export function QuickAdd({
  placeholder = "Add a task…",
  onAdd,
  autoFocus,
}: {
  placeholder?: string;
  onAdd: (title: string) => Promise<boolean>;
  autoFocus?: boolean;
}) {
  const [value, setValue] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        const title = value.trim();
        if (!title || busy) return;
        setBusy(true);
        const ok = await onAdd(title);
        setBusy(false);
        if (ok) setValue("");
      }}
    >
      <input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={placeholder}
        maxLength={200}
        autoFocus={autoFocus}
        disabled={busy}
        aria-label={placeholder}
        className="h-8 w-full rounded-lg border border-transparent bg-transparent px-2 text-[13px] pointer-coarse:h-11 pointer-coarse:text-base placeholder:text-muted-foreground/70 hover:bg-muted/60 focus:border-input focus:bg-card focus:outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
      />
    </form>
  );
}
