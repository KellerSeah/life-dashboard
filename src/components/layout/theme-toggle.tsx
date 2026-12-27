"use client";

import * as React from "react";
import { useTheme } from "next-themes";
import { Monitor, Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ThemePref } from "@/lib/appearance";
import { updateAppearance } from "@/lib/actions/workspace";
import { useSave } from "./save-status";
import { SEGMENTED } from "@/components/ui/misc";

const OPTIONS = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
] as const;

/**
 * Segmented light / dark / system switch. The choice is saved to the account
 * (so it follows you across devices); next-themes applies it instantly.
 */
export function ThemeToggle({ compact }: { compact?: boolean }) {
  const { theme, setTheme } = useTheme();
  const save = useSave();
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);

  const choose = (value: ThemePref) => {
    if (value === theme) return;
    setTheme(value);
    void save(() => updateAppearance({ theme: value }), { refresh: true });
  };

  return (
    <div role="radiogroup" aria-label="Theme" className={SEGMENTED.list}>
      {OPTIONS.map(({ value, label, icon: Icon }) => {
        const active = mounted && theme === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={label}
            title={label}
            onClick={() => choose(value)}
            className={cn(
              SEGMENTED.item,
              "px-2.5",
              active && SEGMENTED.active,
            )}
          >
            <Icon className="size-3.5" />
            {!compact && label}
          </button>
        );
      })}
    </div>
  );
}

/** Adopts the theme saved on the account when it differs from this device's cached choice. */
export function ThemeSync({ saved }: { saved: ThemePref }) {
  const { theme, setTheme } = useTheme();
  const last = React.useRef<ThemePref | null>(null);
  React.useEffect(() => {
    if (last.current === saved) return;
    last.current = saved;
    if (theme !== saved) setTheme(saved);
  }, [saved, theme, setTheme]);
  return null;
}
