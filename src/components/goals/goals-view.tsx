"use client";

import * as React from "react";
import { Archive, ArchiveRestore, CheckCircle2, ChevronDown, Circle, MoreHorizontal, Pencil, Plus, RotateCcw, Target, Trash2, X } from "lucide-react";
import type { Goal, GoalMilestone, GoalWithCounts } from "@/lib/db/schema";
import { addMilestone, deleteGoal, deleteMilestone, setGoalProgress, setGoalStatus, setMilestoneDone } from "@/lib/actions/goals";
import { formatDayMonthYear, relativeDayLabel, type ISODate } from "@/lib/dates";
import { formatAmount, goalPercent, goalPeriodLabel } from "@/lib/goals";
import { cn } from "@/lib/utils";
import { useSave } from "@/components/layout/save-status";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useConfirm } from "@/components/ui/dialog";
import { Input } from "@/components/ui/form";
import { Badge, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, EmptyState, Progress, SEGMENTED } from "@/components/ui/misc";
import { GOAL_CATEGORIES, GoalDialog, type GoalDialogState } from "./goal-dialog";

type Tab = "active" | "completed" | "archived";

export function GoalsView({
  today,
  openNew,
  openId,
  goals,
  milestones,
}: {
  today: ISODate;
  openNew: boolean;
  openId: string | null;
  goals: GoalWithCounts[];
  milestones: GoalMilestone[];
}) {
  const [tab, setTab] = React.useState<Tab>("active");
  const [dialog, setDialog] = React.useState<GoalDialogState>(null);
  const [expanded, setExpanded] = React.useState<string | null>(openId);
  const year = Number(today.slice(0, 4));

  React.useEffect(() => {
    if (openNew) setDialog({ mode: "create" });
    if (openId) {
      const g = goals.find((x) => x.id === openId);
      if (g && g.status !== "active") setTab(g.status);
    }
    if (openNew || openId) window.history.replaceState(null, "", window.location.pathname);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const byTab = goals.filter((g) => g.status === tab);
  const counts = { active: 0, completed: 0, archived: 0 };
  for (const g of goals) counts[g.status]++;

  // Active goals grouped by timeframe: this year's quarters, this year, other periods, open.
  const groups = React.useMemo(() => {
    const order = (g: Goal) =>
      g.timeframe === "quarter" ? `${g.periodYear}-${g.periodQuarter}` : g.timeframe === "year" ? `${g.periodYear}-5` : "9999";
    const map = new Map<string, GoalWithCounts[]>();
    for (const g of byTab) {
      const label = goalPeriodLabel(g);
      map.set(label, [...(map.get(label) ?? []), g]);
    }
    return [...map.entries()].sort(([, a], [, b]) => order(a[0]).localeCompare(order(b[0])));
  }, [byTab]);

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Productivity"
        title="Goals"
        description={counts.active ? `${counts.active} active` : "Set yearly, quarterly or open-ended goals."}
        actions={
          <Button onClick={() => setDialog({ mode: "create" })}>
            <Plus /> New goal
          </Button>
        }
      />

      <div role="tablist" aria-label="Goal status" className={SEGMENTED.list}>
        {(["active", "completed", "archived"] as const).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={cn(SEGMENTED.item, "capitalize", tab === t && SEGMENTED.active)}
          >
            {t} <span className="tabular text-muted-foreground">{counts[t]}</span>
          </button>
        ))}
      </div>

      {byTab.length === 0 ? (
        <EmptyState
          icon={<Target />}
          title={tab === "active" ? "No active goals" : tab === "completed" ? "No completed goals yet" : "Nothing archived"}
          description={tab === "active" ? "Add a goal, choose how you'll measure it, and break it into milestones." : undefined}
          action={tab === "active" ? <Button onClick={() => setDialog({ mode: "create" })}>Add a goal</Button> : undefined}
        />
      ) : (
        groups.map(([label, list]) => (
          <section key={label} className="space-y-2">
            <h2 className="text-eyebrow pt-2 text-muted-foreground">{label}</h2>
            <div className="grid gap-density-gap lg:grid-cols-2">
              {list.map((g) => (
                <GoalCard
                  key={g.id}
                  goal={g}
                  milestones={milestones.filter((m) => m.goalId === g.id)}
                  today={today}
                  expanded={expanded === g.id}
                  onToggle={() => setExpanded(expanded === g.id ? null : g.id)}
                  onEdit={() => setDialog({ mode: "edit", goal: g })}
                />
              ))}
            </div>
          </section>
        ))
      )}

      <GoalDialog state={dialog} year={year} onClose={() => setDialog(null)} />
    </div>
  );
}

function GoalCard({
  goal: g,
  milestones,
  today,
  expanded,
  onToggle,
  onEdit,
}: {
  goal: GoalWithCounts;
  milestones: GoalMilestone[];
  today: ISODate;
  expanded: boolean;
  onToggle: () => void;
  onEdit: () => void;
}) {
  const save = useSave();
  const confirm = useConfirm();
  // Optimistic milestone ticks feed the milestone method immediately.
  const [ms, setMs] = React.useState(milestones);
  React.useEffect(() => setMs(milestones), [milestones]);
  const pct = goalPercent(g, {
    milestonesDone: ms.filter((m) => m.done).length,
    milestonesTotal: ms.length,
    tasksDone: g.tasksDone,
    tasksTotal: g.tasksTotal,
  });
  const manual = g.kind === "quantity" || g.progressMethod === "manual";
  const [value, setValue] = React.useState(g.kind === "quantity" ? (g.currentValue ?? "0") : String(g.progress));
  React.useEffect(() => setValue(g.kind === "quantity" ? (g.currentValue ?? "0") : String(g.progress)), [g.currentValue, g.progress, g.kind]);
  const [newMilestone, setNewMilestone] = React.useState("");
  const toggleMs = async (m: GoalMilestone) => {
    setMs((l) => l.map((x) => (x.id === m.id ? { ...x, done: !m.done } : x)));
    await save(() => setMilestoneDone(m.id, !m.done));
  };
  const removeMs = async (m: GoalMilestone) => {
    setMs((l) => l.filter((x) => x.id !== m.id));
    await save(() => deleteMilestone(m.id));
  };
  const doneMs = ms.filter((m) => m.done).length;
  const category = GOAL_CATEGORIES.find((c) => c.id === g.category)?.label ?? g.category;
  const active = g.status === "active";

  const commitProgress = async () => {
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0) return setValue(g.kind === "quantity" ? (g.currentValue ?? "0") : String(g.progress));
    if (g.kind === "quantity") {
      if (String(n) === String(Number(g.currentValue))) return;
      await save(() => setGoalProgress(g.id, { currentValue: n }));
    } else {
      const p = Math.round(Math.min(100, n));
      setValue(String(p));
      if (p === g.progress) return;
      await save(() => setGoalProgress(g.id, { progress: p }));
    }
  };

  const remove = async () => {
    const ok = await confirm({ title: `Delete “${g.title}”?`, description: "The goal and its milestones will be permanently deleted. Archive it instead to keep a record." });
    if (ok) await save(() => deleteGoal(g.id), { success: "Goal deleted" });
  };

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = newMilestone.trim();
    if (!t) return;
    const res = await save(() => addMilestone(g.id, t));
    if (res.ok) {
      setNewMilestone("");
      setMs((l) => [...l, res.data]);
    }
  };

  return (
    <Card className="p-[calc(var(--density-pad)+4px)]">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 className="text-[18px] font-semibold tracking-tight [overflow-wrap:anywhere]">{g.title}</h3>
            <Badge>{category}</Badge>
            {g.status === "completed" && <Badge tone="success">Completed</Badge>}
          </div>
          <p className="mt-1 text-[12.5px] text-muted-foreground">
            {g.deadline ? `Due ${formatDayMonthYear(g.deadline)}${active && g.deadline >= today ? ` · ${relativeDayLabel(g.deadline, today).toLowerCase()}` : ""}` : goalPeriodLabel(g)}
            {ms.length > 0 && ` · ${doneMs}/${ms.length} milestones`}
          </p>
        </div>
        <span className="text-metric shrink-0" aria-hidden>
          {pct}%
        </span>
        <DropdownMenu>
          <DropdownMenuTrigger className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={`Actions for ${g.title}`}>
            <MoreHorizontal className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem onSelect={onEdit}>
              <Pencil /> Edit
            </DropdownMenuItem>
            {active && (
              <DropdownMenuItem onSelect={() => save(() => setGoalStatus(g.id, "completed"), { success: "Goal marked complete" })}>
                <CheckCircle2 /> Mark complete
              </DropdownMenuItem>
            )}
            {!active && (
              <DropdownMenuItem onSelect={() => save(() => setGoalStatus(g.id, "active"), { success: "Goal reopened" })}>
                {g.status === "archived" ? <ArchiveRestore /> : <RotateCcw />} {g.status === "archived" ? "Restore" : "Reopen"}
              </DropdownMenuItem>
            )}
            {g.status !== "archived" && (
              <DropdownMenuItem onSelect={() => save(() => setGoalStatus(g.id, "archived"), { success: "Goal archived" })}>
                <Archive /> Archive
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem destructive onSelect={remove}>
              <Trash2 /> Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="mt-4">
        <Progress value={pct} className="h-1.5" aria-label={`${g.title}: ${pct}% complete`} />
      </div>

      {!manual && (
        <p className="mt-2 text-xs text-muted-foreground tabular">
          {g.progressMethod === "milestones"
            ? `From milestones: ${ms.filter((m) => m.done).length} of ${ms.length} done`
            : `From linked tasks: ${g.tasksDone ?? 0} of ${g.tasksTotal ?? 0} done`}
        </p>
      )}
      {manual && !!g.tasksTotal && (
        <p className="mt-2 text-xs text-muted-foreground tabular">
          {g.tasksDone ?? 0} of {g.tasksTotal} linked tasks done (not counted: progress is set by hand)
        </p>
      )}

      {active && manual && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <label htmlFor={`gp-${g.id}`}>{g.kind === "quantity" ? "Current" : "Progress (%)"}</label>
          <Input
            id={`gp-${g.id}`}
            type="number"
            inputMode="decimal"
            min={0}
            max={g.kind === "completion" ? 100 : undefined}
            step={g.kind === "completion" ? 5 : "any"}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onBlur={commitProgress}
            onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
            className="h-8 w-24 tabular"
          />
          {g.kind === "quantity" && (
            <span className="tabular">
              of {formatAmount(g.targetValue)} {g.unit}
            </span>
          )}
        </div>
      )}

      <button type="button" onClick={onToggle} aria-expanded={expanded} className="mt-3 flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground">
        <ChevronDown className={cn("size-3.5 transition-transform", expanded && "rotate-180")} />
        {expanded ? "Hide details" : ms.length ? "Milestones & details" : "Add milestones"}
      </button>

      {expanded && (
        <div className="mt-2 space-y-2 border-t border-border pt-3">
          {g.description && <p className="text-[13px] text-secondary-foreground [overflow-wrap:anywhere]">{g.description}</p>}
          <ul className="space-y-0.5">
            {ms.map((m) => (
              <li key={m.id} className="group flex items-center gap-2 rounded-md px-1 py-1 hover:bg-muted/60">
                <button
                  type="button"
                  aria-pressed={m.done}
                  aria-label={`${m.title}: ${m.done ? "done" : "not done"}`}
                  onClick={() => toggleMs(m)}
                  className="relative text-muted-foreground after:absolute after:-inset-1 after:content-[''] hover:text-foreground pointer-coarse:after:-inset-3.5"
                >
                  {m.done ? <CheckCircle2 className="size-4 text-success" /> : <Circle className="size-4" />}
                </button>
                <span className={cn("min-w-0 flex-1 text-[13px] [overflow-wrap:anywhere]", m.done && "text-muted-foreground line-through")}>{m.title}</span>
                <button
                  type="button"
                  aria-label={`Delete milestone ${m.title}`}
                  onClick={() => removeMs(m)}
                  className="rounded p-0.5 text-muted-foreground opacity-100 hover:text-destructive lg:opacity-0 lg:group-hover:opacity-100 lg:focus-visible:opacity-100"
                >
                  <X className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
          <form onSubmit={add} className="flex gap-2">
            <Input value={newMilestone} onChange={(e) => setNewMilestone(e.target.value)} placeholder="Add a milestone" maxLength={200} className="h-8" aria-label="New milestone" />
            <Button type="submit" variant="outline" size="sm" disabled={!newMilestone.trim()}>
              Add
            </Button>
          </form>
          {g.notes && <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{g.notes}</p>}
        </div>
      )}
    </Card>
  );
}
