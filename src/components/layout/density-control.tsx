"use client";

import * as React from "react";
import { DENSITIES, type Density } from "@/lib/appearance";
import { updateAppearance } from "@/lib/actions/workspace";
import { cn } from "@/lib/utils";
import { useSave } from "./save-status";

/** Three bars whose spacing shows the density (compact → comfortable). */
function DensityGlyph({ gap }: { gap: number }) {
  const h = 3 * 2 + gap * 2;
  return (
    <svg viewBox={`0 0 12 ${h}`} width="12" height="12" aria-hidden className="shrink-0">
      {[0, 1, 2].map((i) => (
        <rect key={i} x="0" y={i * (2 + gap)} width="12" height="2" rx="1" fill="currentColor" />
      ))}
    </svg>
  );
}

const GAP: Record<Density, number> = { compact: 1, balanced: 2.5, comfortable: 4 };

/**
 * Density switch for the command toolbar. Applies instantly (html[data-density])
 * and saves to the account, like the Settings control.
 */
export function DensityControl({ initial, className }: { initial: Density; className?: string }) {
  const save = useSave();
  const [value, setValue] = React.useState<Density>(initial);
  React.useEffect(() => setValue(initial), [initial]);
  const choose = (d: Density) => {
    if (d === value) return;
    const previous = value;
    setValue(d);
    document.documentElement.dataset.density = d;
    save(() => updateAppearance({ density: d })).then((r) => {
      if (!r.ok) {
        setValue(previous);
        document.documentElement.dataset.density = previous;
      }
    });
  };
  return (
    <div className={cn("flex h-9 items-center gap-1 rounded-lg border border-border bg-card pl-2.5 pr-0.5 pointer-coarse:h-11", className)}>
      <span className="text-xs text-secondary-foreground" id="density-label">
        Density
      </span>
      <div role="radiogroup" aria-labelledby="density-label" className="flex">
        {DENSITIES.map((d) => (
          <button
            key={d.id}
            type="button"
            role="radio"
            aria-checked={value === d.id}
            aria-label={d.label}
            title={d.label}
            onClick={() => choose(d.id)}
            className={cn(
              "relative flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors duration-[var(--duration-fast)] hover:text-foreground pointer-coarse:size-10",
              value === d.id && "bg-control-active text-foreground",
            )}
          >
            <DensityGlyph gap={GAP[d.id]} />
          </button>
        ))}
      </div>
    </div>
  );
}
