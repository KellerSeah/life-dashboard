"use client";

import * as React from "react";
import {
  BookOpen, Brain, Camera, Check, Clapperboard, Code, Droplet, Dumbbell, Footprints, Heart, Leaf, Moon, Music, Palette, PenLine, Repeat, Sun,
  type LucideIcon,
} from "lucide-react";
import type { Habit } from "@/lib/db/schema";
import { resolveAccent } from "@/lib/appearance";
import { setCheckin } from "@/lib/actions/habits";
import { formatDayMonth, formatWeekday, type ISODate } from "@/lib/dates";
import { HABIT_ICONS, type HabitIcon } from "@/lib/habits";
import { cn } from "@/lib/utils";
import { useSave } from "@/components/layout/save-status";

export const ICONS: Record<HabitIcon, LucideIcon> = {
  repeat: Repeat, dumbbell: Dumbbell, "book-open": BookOpen, camera: Camera, clapperboard: Clapperboard, "pen-line": PenLine, brain: Brain,
  moon: Moon, droplet: Droplet, footprints: Footprints, music: Music, palette: Palette, code: Code, sun: Sun, heart: Heart, leaf: Leaf,
};

export function HabitIconView({ icon, className }: { icon: string; className?: string }) {
  const Icon = (HABIT_ICONS as readonly string[]).includes(icon) ? ICONS[icon as HabitIcon] : Repeat;
  return <Icon className={className} />;
}

/** CSS variables for a habit's colour in both modes (accessible, from the accent system). */
export function habitColorVars(color: string): React.CSSProperties {
  const acc = resolveAccent({ accent: color as never, accentCustom: null });
  return { "--hl": acc.light.accent, "--hd": acc.dark.accent, "--hls": acc.light.soft, "--hds": acc.dark.soft, "--hlo": acc.light.on, "--hdo": acc.dark.on } as React.CSSProperties;
}

/** Check-in toggle. Done = filled with the habit colour plus a tick (never colour alone). */
export function CheckToggle({
  habit,
  date,
  done,
  scheduled,
  onChange,
  size = "md",
  label,
}: {
  habit: Habit;
  date: ISODate;
  done: boolean;
  scheduled: boolean;
  onChange: (done: boolean) => void;
  size?: "sm" | "md";
  label?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={done}
      aria-label={label ?? `${habit.name}, ${formatWeekday(date)} ${formatDayMonth(date)}: ${done ? "done" : scheduled ? "not done" : "not scheduled"}`}
      onClick={() => onChange(!done)}
      style={habitColorVars(habit.color)}
      className={cn(
        "flex shrink-0 items-center justify-center rounded-md border transition-colors",
        size === "sm" ? "size-7" : "size-9",
        done
          ? "border-transparent bg-[var(--hl)] text-[var(--hlo)] dark:bg-[var(--hd)] dark:text-[var(--hdo)]"
          : scheduled
            ? "border-input/70 hover:border-input hover:bg-muted"
            : "border-dashed border-border text-muted-foreground hover:bg-muted",
      )}
    >
      {done && <Check className={size === "sm" ? "size-3.5" : "size-4"} strokeWidth={3} />}
    </button>
  );
}

/** Optimistic check-in state + server sync for a list of habits. */
export function useCheckins(initial: { habitId: string; date: string }[]) {
  const save = useSave();
  const toKey = (h: string, d: string) => `${h}|${d}`;
  const [set, setSet] = React.useState(() => new Set(initial.map((c) => toKey(c.habitId, c.date))));
  React.useEffect(() => setSet(new Set(initial.map((c) => toKey(c.habitId, c.date)))), [initial]);
  const has = (h: string, d: string) => set.has(toKey(h, d));
  const toggle = async (habitId: string, date: string, done: boolean) => {
    setSet((s) => {
      const n = new Set(s);
      if (done) n.add(toKey(habitId, date));
      else n.delete(toKey(habitId, date));
      return n;
    });
    await save(() => setCheckin({ habitId, date, done }));
  };
  const datesFor = (habitId: string) => new Set([...set].filter((k) => k.startsWith(`${habitId}|`)).map((k) => k.slice(habitId.length + 1)));
  return { has, toggle, datesFor };
}
