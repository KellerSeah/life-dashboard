"use client";

import * as React from "react";
import type { Habit } from "@/lib/db/schema";
import { createHabit, updateHabit } from "@/lib/actions/habits";
import { EVERY_DAY, HABIT_COLORS, HABIT_ICONS, WEEKDAYS, type HabitIcon } from "@/lib/habits";
import { resolveAccent } from "@/lib/appearance";
import { cn } from "@/lib/utils";
import { useSave } from "@/components/layout/save-status";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/form";
import { ICONS } from "./habit-parts";

export type HabitDialogState = { mode: "create"; name?: string } | { mode: "edit"; habit: Habit } | null;

/** Suggestions from the product brief. Shown as one-tap names only; nothing is created until you save. */
const SUGGESTIONS: { name: string; icon: HabitIcon }[] = [
  { name: "Exercise", icon: "dumbbell" },
  { name: "Reading", icon: "book-open" },
  { name: "Photography practice", icon: "camera" },
  { name: "Video editing practice", icon: "clapperboard" },
  { name: "Learn something new", icon: "brain" },
  { name: "Journaling", icon: "pen-line" },
  { name: "Sleep on time", icon: "moon" },
];

export function HabitDialog({ state, onClose }: { state: HabitDialogState; onClose: () => void }) {
  return (
    <Dialog open={!!state} onOpenChange={(o) => !o && onClose()}>
      {state && (
        <DialogContent
          title={state.mode === "edit" ? "Edit habit" : "New habit"}
          description={state.mode === "edit" ? "Schedule changes apply from today; past days keep the schedule they had." : undefined}
        >
          <HabitForm key={state.mode === "edit" ? state.habit.id : "new"} state={state} onDone={onClose} />
        </DialogContent>
      )}
    </Dialog>
  );
}

function HabitForm({ state, onDone }: { state: NonNullable<HabitDialogState>; onDone: () => void }) {
  const save = useSave();
  const h = state.mode === "edit" ? state.habit : null;
  const [name, setName] = React.useState(h?.name ?? (state.mode === "create" ? (state.name ?? "") : ""));
  const [icon, setIcon] = React.useState<HabitIcon>((h?.icon as HabitIcon) ?? "repeat");
  const [color, setColor] = React.useState<(typeof HABIT_COLORS)[number]>((h?.color as (typeof HABIT_COLORS)[number]) ?? "neutral");
  const [schedule, setSchedule] = React.useState(h?.schedule ?? EVERY_DAY);
  const [notes, setNotes] = React.useState(h?.notes ?? "");
  const [error, setError] = React.useState<string>();
  const [busy, setBusy] = React.useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError("Name is required.");
    if (!schedule) return setError("Choose at least one day.");
    setError(undefined);
    setBusy(true);
    const input = { name, icon, color, schedule, notes };
    const res = h
      ? await save(() => updateHabit(h.id, input), { success: "Habit updated" })
      : await save(() => createHabit(input), { success: "Habit added" });
    setBusy(false);
    if (res.ok) onDone();
    else setError(res.error);
  };

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <Field label="Name" htmlFor="habit-name" error={error}>
        <Input id="habit-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus aria-invalid={!!error} placeholder="e.g. Read for 20 minutes" />
      </Field>
      {!h && !name && (
        <div className="flex flex-wrap gap-1.5" aria-label="Suggestions">
          {SUGGESTIONS.map((s) => (
            <button
              key={s.name}
              type="button"
              onClick={() => {
                setName(s.name);
                setIcon(s.icon);
              }}
              className="rounded-md border border-border px-2 py-1 text-xs text-secondary-foreground hover:border-input hover:text-foreground"
            >
              {s.name}
            </button>
          ))}
        </div>
      )}

      <Field label="Days">
        <div className="flex flex-wrap gap-1" role="group" aria-label="Scheduled days">
          {WEEKDAYS.map((d) => {
            const on = (schedule & d.bit) !== 0;
            return (
              <button
                key={d.bit}
                type="button"
                aria-pressed={on}
                aria-label={d.label}
                onClick={() => setSchedule(schedule ^ d.bit)}
                className={cn(
                  "h-9 w-11 rounded-md border text-xs font-medium transition-colors",
                  on ? "border-transparent bg-primary text-primary-foreground" : "border-input/70 text-muted-foreground hover:bg-muted",
                )}
              >
                {d.short}
              </button>
            );
          })}
        </div>
        <div className="mt-1.5 flex gap-2 text-xs">
          <button type="button" className="text-muted-foreground underline-offset-2 hover:text-foreground hover:underline" onClick={() => setSchedule(EVERY_DAY)}>
            Every day
          </button>
          <button type="button" className="text-muted-foreground underline-offset-2 hover:text-foreground hover:underline" onClick={() => setSchedule(31)}>
            Weekdays
          </button>
          <button type="button" className="text-muted-foreground underline-offset-2 hover:text-foreground hover:underline" onClick={() => setSchedule(96)}>
            Weekends
          </button>
        </div>
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Icon">
          <div className="grid grid-cols-8 gap-1" role="radiogroup" aria-label="Icon">
            {HABIT_ICONS.map((id) => {
              const Icon = ICONS[id];
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={icon === id}
                  aria-label={id.replace(/-/g, " ")}
                  onClick={() => setIcon(id)}
                  className={cn(
                    "flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
                    icon === id && "bg-accent-soft text-foreground ring-1 ring-input",
                  )}
                >
                  <Icon className="size-4" />
                </button>
              );
            })}
          </div>
        </Field>
        <Field label="Colour">
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Colour">
            {HABIT_COLORS.map((c) => {
              const acc = resolveAccent({ accent: c, accentCustom: null });
              return (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={color === c}
                  aria-label={c}
                  onClick={() => setColor(c)}
                  className={cn("size-7 rounded-full ring-offset-2 ring-offset-popover", color === c ? "ring-2 ring-foreground" : "ring-1 ring-border")}
                  style={{ background: `linear-gradient(135deg, ${acc.light.accent} 50%, ${acc.dark.accent} 50%)` }}
                />
              );
            })}
          </div>
        </Field>
      </div>

      <Field label="Notes" htmlFor="habit-notes" optional>
        <Textarea id="habit-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} rows={2} />
      </Field>

      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" loading={busy}>
          {h ? "Save changes" : "Add habit"}
        </Button>
      </DialogFooter>
    </form>
  );
}
