"use client";

import * as React from "react";
import type { Goal } from "@/lib/db/schema";
import { createGoal, updateGoal } from "@/lib/actions/goals";
import { useSave } from "@/components/layout/save-status";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { cn } from "@/lib/utils";
import { SEGMENTED } from "@/components/ui/misc";

export type GoalDialogState = { mode: "create" } | { mode: "edit"; goal: Goal } | null;

export const GOAL_CATEGORIES = [
  { id: "career", label: "Career" },
  { id: "education", label: "Education" },
  { id: "creative", label: "Creative" },
  { id: "health", label: "Health" },
  { id: "personal", label: "Personal" },
  { id: "finance", label: "Finance" },
  { id: "other", label: "Other" },
] as const;

export function GoalDialog({ state, year, onClose }: { state: GoalDialogState; year: number; onClose: () => void }) {
  return (
    <Dialog open={!!state} onOpenChange={(o) => !o && onClose()}>
      {state && (
        <DialogContent title={state.mode === "edit" ? "Edit goal" : "New goal"}>
          <GoalForm key={state.mode === "edit" ? state.goal.id : "new"} state={state} year={year} onDone={onClose} />
        </DialogContent>
      )}
    </Dialog>
  );
}

function GoalForm({ state, year, onDone }: { state: NonNullable<GoalDialogState>; year: number; onDone: () => void }) {
  const save = useSave();
  const g = state.mode === "edit" ? state.goal : null;
  const [title, setTitle] = React.useState(g?.title ?? "");
  const [description, setDescription] = React.useState(g?.description ?? "");
  const [category, setCategory] = React.useState<string>(g?.category ?? "personal");
  const [timeframe, setTimeframe] = React.useState<"year" | "quarter" | "open">(g?.timeframe ?? "year");
  const [periodYear, setPeriodYear] = React.useState(g?.periodYear ?? year);
  const [periodQuarter, setPeriodQuarter] = React.useState(g?.periodQuarter ?? 1);
  const [kind, setKind] = React.useState<"completion" | "quantity">(g?.kind ?? "completion");
  const [method, setMethod] = React.useState<"manual" | "milestones" | "tasks">(g?.progressMethod ?? "manual");
  const [target, setTarget] = React.useState(g?.targetValue ?? "");
  const [current, setCurrent] = React.useState(g?.currentValue ?? "0");
  const [unit, setUnit] = React.useState(g?.unit ?? "");
  const [deadline, setDeadline] = React.useState(g?.deadline ?? "");
  const [notes, setNotes] = React.useState(g?.notes ?? "");
  const [error, setError] = React.useState<string>();
  const [busy, setBusy] = React.useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return setError("Title is required.");
    const t = Number(target);
    const c = Number(current || 0);
    if (kind === "quantity" && !(t > 0)) return setError("Set a target above zero.");
    if (kind === "quantity" && !(c >= 0)) return setError("Progress can't be negative.");
    setError(undefined);
    setBusy(true);
    const input = {
      title,
      description,
      category: category as Goal["category"],
      timeframe,
      periodYear: timeframe === "open" ? null : periodYear,
      periodQuarter: timeframe === "quarter" ? periodQuarter : null,
      kind,
      progressMethod: kind === "completion" ? method : "manual",
      targetValue: kind === "quantity" ? t : null,
      currentValue: kind === "quantity" ? c : null,
      unit: kind === "quantity" ? unit : null,
      deadline: deadline || null,
      notes,
    };
    const res = g
      ? await save(() => updateGoal(g.id, input), { success: "Goal updated" })
      : await save(() => createGoal(input), { success: "Goal added" });
    setBusy(false);
    if (res.ok) onDone();
    else setError(res.error);
  };

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <Field label="Goal" htmlFor="goal-title" error={error}>
        <Input id="goal-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} autoFocus aria-invalid={!!error} placeholder="e.g. Build a cinematography portfolio" />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Category" htmlFor="goal-cat">
          <Select id="goal-cat" value={category} onChange={(e) => setCategory(e.target.value)}>
            {GOAL_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Due" htmlFor="goal-deadline" optional>
          <Input id="goal-deadline" type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
        </Field>
      </div>

      <Field label="Timeframe">
        <div className="flex flex-wrap items-center gap-2">
          <div role="radiogroup" aria-label="Timeframe" className={SEGMENTED.list}>
            {(["year", "quarter", "open"] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="radio"
                aria-checked={timeframe === t}
                onClick={() => setTimeframe(t)}
                className={cn(SEGMENTED.item, timeframe === t && SEGMENTED.active)}
              >
                {t === "year" ? "Yearly" : t === "quarter" ? "Quarterly" : "No timeframe"}
              </button>
            ))}
          </div>
          {timeframe !== "open" && (
            <Select aria-label="Year" value={periodYear} onChange={(e) => setPeriodYear(Number(e.target.value))} className="h-8 w-auto">
              {[year - 1, year, year + 1, year + 2].map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </Select>
          )}
          {timeframe === "quarter" && (
            <Select aria-label="Quarter" value={periodQuarter} onChange={(e) => setPeriodQuarter(Number(e.target.value))} className="h-8 w-auto">
              {[1, 2, 3, 4].map((q) => (
                <option key={q} value={q}>
                  Q{q}
                </option>
              ))}
            </Select>
          )}
        </div>
      </Field>

      <Field label="How will you measure it?">
        <div role="radiogroup" aria-label="Goal type" className="grid gap-2 sm:grid-cols-2">
          {(
            [
              ["completion", "Done or not", "Progress as a percentage"],
              ["quantity", "Reach a number", "e.g. 12 short films, 50 km"],
            ] as const
          ).map(([id, label, hint]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={kind === id}
              onClick={() => setKind(id)}
              className={cn("rounded-md border px-3 py-2 text-left", kind === id ? "border-foreground/60 bg-accent-soft" : "border-input/60 hover:bg-muted")}
            >
              <span className="block text-[13px] font-medium">{label}</span>
              <span className="block text-xs text-muted-foreground">{hint}</span>
            </button>
          ))}
        </div>
      </Field>

      {kind === "completion" && (
        <Field
          label="Progress comes from"
          htmlFor="goal-method"
          hint={
            method === "manual"
              ? "You set the percentage yourself."
              : method === "milestones"
                ? "The share of this goal's milestones that are done."
                : "The share of tasks linked to this goal that are done (link tasks from the task editor)."
          }
        >
          <Select id="goal-method" value={method} onChange={(e) => setMethod(e.target.value as typeof method)}>
            <option value="manual">I&apos;ll set it myself</option>
            <option value="milestones">Milestones</option>
            <option value="tasks">Linked tasks</option>
          </Select>
        </Field>
      )}

      {kind === "quantity" && (
        <div className="grid grid-cols-3 gap-3">
          <Field label="Current" htmlFor="goal-current">
            <Input id="goal-current" type="number" inputMode="decimal" min={0} step="any" value={current} onChange={(e) => setCurrent(e.target.value)} />
          </Field>
          <Field label="Target" htmlFor="goal-target">
            <Input id="goal-target" type="number" inputMode="decimal" min={0} step="any" value={target} onChange={(e) => setTarget(e.target.value)} />
          </Field>
          <Field label="Unit" htmlFor="goal-unit" optional>
            <Input id="goal-unit" value={unit} onChange={(e) => setUnit(e.target.value)} maxLength={20} placeholder="films" />
          </Field>
        </div>
      )}

      <Field label="Why it matters" htmlFor="goal-desc" optional>
        <Textarea id="goal-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={4000} rows={2} />
      </Field>
      <Field label="Notes" htmlFor="goal-notes" optional>
        <Textarea id="goal-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={4000} rows={2} />
      </Field>

      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" loading={busy}>
          {g ? "Save changes" : "Add goal"}
        </Button>
      </DialogFooter>
    </form>
  );
}
