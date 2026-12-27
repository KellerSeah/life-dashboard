"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { CalendarDays, CornerDownLeft, ListPlus, Loader2, Repeat, Search, Sun, Target, CheckSquare } from "lucide-react";
import type { ResolvedModule } from "@/lib/modules";
import { isModuleActive } from "@/lib/modules";
import { createTask } from "@/lib/actions/planner";
import { searchWorkspace, type SearchHit } from "@/lib/actions/search";
import { cn } from "@/lib/utils";
import { useSave } from "./save-status";

type Item = {
  key: string;
  group: string;
  label: string;
  hint?: string | null;
  icon: React.ComponentType<{ className?: string }>;
  run: () => void | Promise<void>;
};

const KIND_ICON = { task: CheckSquare, event: CalendarDays, habit: Repeat, goal: Target } as const;

/**
 * Cmd/Ctrl+K: go to a section, add a task, or search your own tasks, events,
 * habits and goals (server-side, under the same access rules as every page).
 * Fully keyboard operable: type, ↑/↓, Enter, Esc.
 */
export function CommandPalette({
  open,
  onOpenChange,
  modules,
  today,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  modules: ResolvedModule[];
  today: string;
}) {
  const router = useRouter();
  const save = useSave();
  const [q, setQ] = React.useState("");
  const [hits, setHits] = React.useState<SearchHit[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [active, setActive] = React.useState(0);
  const listRef = React.useRef<HTMLDivElement>(null);
  const tasksOn = isModuleActive(modules, "tasks");

  React.useEffect(() => {
    if (!open) {
      setQ("");
      setHits([]);
      setActive(0);
    }
  }, [open]);

  // Debounced server search.
  React.useEffect(() => {
    const term = q.trim();
    if (!open || term.length < 2) {
      setHits([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    let cancelled = false;
    const t = setTimeout(async () => {
      const res = await searchWorkspace(term).catch(() => null);
      if (cancelled) return;
      setLoading(false);
      setHits(res && res.ok ? res.data : []);
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q, open]);

  const go = React.useCallback(
    (href: string) => {
      onOpenChange(false);
      router.push(href);
    },
    [onOpenChange, router],
  );

  const items = React.useMemo<Item[]>(() => {
    const term = q.trim();
    const lower = term.toLowerCase();
    const out: Item[] = [];
    if (term && tasksOn) {
      out.push({
        key: "add-today",
        group: "Create",
        label: `Add “${term}” to today`,
        icon: Sun,
        run: async () => {
          onOpenChange(false);
          await save(() => createTask({ title: term, day: today }), { success: "Task added to today" });
        },
      });
      out.push({
        key: "add-unplanned",
        group: "Create",
        label: `Add “${term}” as a task`,
        hint: "Not planned yet",
        icon: ListPlus,
        run: async () => {
          onOpenChange(false);
          await save(() => createTask({ title: term }), { success: "Task added" });
        },
      });
    }
    for (const h of hits) {
      out.push({ key: `${h.kind}-${h.id}`, group: "Results", label: h.title, hint: h.meta, icon: KIND_ICON[h.kind], run: () => go(h.href) });
    }
    for (const m of modules) {
      if (!m.active || !m.available) continue;
      if (lower && !m.name.toLowerCase().includes(lower)) continue;
      out.push({ key: `nav-${m.id}`, group: "Go to", label: m.name, icon: m.icon, run: () => go(m.href) });
    }
    return out;
  }, [q, hits, modules, tasksOn, today, go, onOpenChange, save]);

  React.useEffect(() => setActive(0), [q, hits.length]);
  React.useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, items.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      void items[active]?.run();
    }
  };

  let lastGroup = "";
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-[var(--overlay)] data-[state=open]:animate-fade-in" />
        <DialogPrimitive.Content
          className="fixed left-1/2 top-[12vh] z-50 w-[calc(100%-1.5rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-xl border border-border bg-popover shadow-lift data-[state=open]:animate-rise"
          onKeyDown={onKeyDown}
        >
          <DialogPrimitive.Title className="sr-only">Search and commands</DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">
            Type to search your workspace or add a task. Use the arrow keys and Enter.
          </DialogPrimitive.Description>
          <div className="flex items-center gap-2 border-b border-border px-3">
            <Search className="size-4 shrink-0 text-muted-foreground" />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              maxLength={100}
              placeholder={tasksOn ? "Search, jump to a section, or type a new task…" : "Search or jump to a section…"}
              className="h-12 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              role="combobox"
              aria-expanded
              aria-controls="command-list"
              aria-activedescendant={items[active] ? `cmd-${items[active].key}` : undefined}
              aria-autocomplete="list"
            />
            {loading && <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" />}
          </div>
          <div ref={listRef} id="command-list" role="listbox" aria-label="Results" className="scrollbar-thin max-h-[min(60vh,420px)] overflow-y-auto p-1.5">
            {items.length === 0 && (
              <p className="px-3 py-8 text-center text-sm text-muted-foreground">{loading ? "Searching…" : "No matches"}</p>
            )}
            {items.map((it, i) => {
              const header = it.group !== lastGroup ? it.group : null;
              lastGroup = it.group;
              const Icon = it.icon;
              return (
                <React.Fragment key={it.key}>
                  {header && <p className="px-2 pb-1 pt-2 text-[11px] font-medium text-muted-foreground">{header}</p>}
                  <div
                    id={`cmd-${it.key}`}
                    role="option"
                    aria-selected={i === active}
                    data-index={i}
                    onMouseMove={() => setActive(i)}
                    onClick={() => void it.run()}
                    className={cn(
                      "flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-2 text-[13px]",
                      i === active ? "bg-accent-soft text-foreground" : "text-secondary-foreground",
                    )}
                  >
                    <Icon className="size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate">{it.label}</span>
                    {it.hint && <span className="shrink-0 text-xs text-muted-foreground">{it.hint}</span>}
                    {i === active && <CornerDownLeft className="size-3.5 shrink-0 text-muted-foreground" />}
                  </div>
                </React.Fragment>
              );
            })}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
