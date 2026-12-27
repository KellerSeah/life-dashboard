"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  Copy,
  LayoutGrid,
  CalendarPlus,
  Pencil,
  Plus,
  Repeat,
  RotateCcw,
  SlidersHorizontal,
  Target,
  Trash2,
  X,
} from "lucide-react";
import type { StoredModulePref } from "@/lib/db/schema";
import { resolveModules, getModule, isModuleActive } from "@/lib/modules";
import {
  DATA_WIDGET_TYPES,
  defaultLayoutConfig,
  getWidgetDef,
  LAYOUT_PRESETS,
  MAX_WIDGETS,
  newInstanceId,
  orderedWidgets,
  WIDGET_TYPES,
  widgetSize,
  widgetVisibility,
  type LayoutConfig,
  type WidgetInstance,
} from "@/lib/dashboard";
import { createLayout, deleteLayout, renameLayout, resetLayout, saveLayout, setActiveLayout } from "@/lib/actions/dashboard";
import { formatWeekday, parseISODate } from "@/lib/dates";
import { occursOn } from "@/components/calendar/agenda";
import { PageToolbar } from "@/components/layout/page-toolbar";
import type { CaptureLink } from "@/components/layout/quick-capture";
import { cn } from "@/lib/utils";
import { useSave } from "@/components/layout/save-status";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, useConfirm } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/form";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  Skeleton,
} from "@/components/ui/misc";
import { PHONE_TILE_TYPES, renderWidget, WidgetBoundary, type WidgetData } from "./widgets";

type LayoutRow = { id: string; name: string; revision: number; config: LayoutConfig };


function useIsPhone() {
  const [phone, setPhone] = React.useState(false);
  React.useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const update = () => setPhone(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return phone;
}

const EYEBROW_DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** One line under the greeting, built only from records already on the page (never invented). */
function daySummary(data: WidgetData, mods: ReturnType<typeof resolveModules>): string {
  const parts: string[] = [];
  if (data.todayTasks.length) {
    const open = data.todayTasks.filter((t) => !t.completedAt).length;
    parts.push(open ? `${open} ${open === 1 ? "task" : "tasks"} to do today` : "Today's tasks are done");
  }
  if (data.agendaEvents && isModuleActive(mods, "calendar")) {
    const n = data.agendaEvents.filter((e) => occursOn(e, data.today, data.timezone)).length;
    if (n) parts.push(`${n} ${n === 1 ? "event" : "events"}`);
  }
  if (data.upcoming.length) parts.push(`${data.upcoming.length} upcoming ${data.upcoming.length === 1 ? "deadline" : "deadlines"}`);
  return parts.length ? `${parts.join(" · ")}.` : "Here's your day at a glance.";
}

function greeting(tz: string) {
  const h = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: tz }).format(new Date()));
  return h < 5 ? "Good evening" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

/**
 * The dashboard: a user-arranged grid of widget instances from the active
 * layout. Edit mode works on a draft (Cancel restores the saved layout; Save
 * uses optimistic concurrency; a conflict keeps the draft on screen). On
 * phones, reordering edits a separate phone order so the desktop arrangement
 * is never disturbed.
 */
export function Dashboard({
  name,
  layouts,
  activeId,
  modules,
  loadedTypes,
  data,
}: {
  name: string;
  layouts: LayoutRow[];
  activeId: string;
  modules: StoredModulePref[] | null;
  loadedTypes: string[];
  data: WidgetData;
}) {
  const router = useRouter();
  const save = useSave();
  const confirm = useConfirm();
  const phone = useIsPhone();
  const mods = React.useMemo(() => resolveModules(modules), [modules]);
  const active = layouts.find((l) => l.id === activeId)!;

  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState<LayoutConfig>(active.config);
  const [busy, setBusy] = React.useState(false);
  const [conflict, setConflict] = React.useState(false);
  const [picker, setPicker] = React.useState(false);
  const [layoutDialog, setLayoutDialog] = React.useState<null | { mode: "new" } | { mode: "rename" }>(null);
  const [hello, setHello] = React.useState<string | null>(null);
  React.useEffect(() => setHello(greeting(data.timezone)), [data.timezone]);

  // Outside edit mode, always mirror the saved layout.
  React.useEffect(() => {
    if (!editing) setDraft(active.config);
  }, [active.config, editing]);

  const dirty = editing && JSON.stringify(draft) !== JSON.stringify(active.config);
  React.useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // After a successful save, show the saved layout until the server's fresh copy arrives.
  const [justSaved, setJustSaved] = React.useState<LayoutConfig | null>(null);
  React.useEffect(() => setJustSaved(null), [active.config]);
  const shown = editing ? draft : (justSaved ?? active.config);
  const list = orderedWidgets(shown, phone);
  const visibleCount = list.filter((w) => widgetVisibility(w, mods) === "visible").length;
  const captureLinks: CaptureLink[] = React.useMemo(
    () =>
      [
        isModuleActive(mods, "calendar") && { label: "Event", href: "/calendar?new=1", icon: CalendarPlus },
        isModuleActive(mods, "habits") && { label: "Habit", href: "/habits?new=1", icon: Repeat },
        isModuleActive(mods, "goals") && { label: "Goal", href: "/goals?new=1", icon: Target },
      ].filter(Boolean) as CaptureLink[],
    [mods],
  );

  // ─── Draft edits ──────────────────────────────────────────────────────────
  const move = (id: string, dir: -1 | 1) =>
    setDraft((d) => {
      if (phone) {
        const order = d.mobileOrder ?? d.widgets.map((w) => w.id);
        const i = order.indexOf(id);
        const j = i + dir;
        if (i < 0 || j < 0 || j >= order.length) return d;
        const next = [...order];
        [next[i], next[j]] = [next[j], next[i]];
        return { ...d, mobileOrder: next };
      }
      const i = d.widgets.findIndex((w) => w.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= d.widgets.length) return d;
      const next = [...d.widgets];
      [next[i], next[j]] = [next[j], next[i]];
      return { ...d, widgets: next };
    });
  const resize = (id: string, w: 1 | 2 | 3) => setDraft((d) => ({ ...d, widgets: d.widgets.map((x) => (x.id === id ? { ...x, w } : x)) }));
  const setHeight = (id: string, h: 1 | 2) =>
    setDraft((d) => ({
      ...d,
      widgets: d.widgets.map((x) => {
        if (x.id !== id) return x;
        const { h: _old, ...rest } = x;
        void _old;
        return h === 2 ? { ...rest, h } : rest;
      }),
    }));
  const remove = (id: string) =>
    setDraft((d) => ({ ...d, widgets: d.widgets.filter((x) => x.id !== id), ...(d.mobileOrder ? { mobileOrder: d.mobileOrder.filter((x) => x !== id) } : {}) }));
  const add = (type: string) => {
    const def = getWidgetDef(type)!;
    const inst: WidgetInstance = { id: newInstanceId(), type, w: def.defaultW };
    setDraft((d) => ({ ...d, widgets: [...d.widgets, inst], ...(d.mobileOrder ? { mobileOrder: [...d.mobileOrder, inst.id] } : {}) }));
    setPicker(false);
  };

  const startEditing = () => {
    setDraft(active.config);
    setConflict(false);
    setEditing(true);
  };
  const cancel = () => {
    setDraft(active.config);
    setEditing(false);
    setConflict(false);
  };
  const commit = async () => {
    setBusy(true);
    const res = await save(() => saveLayout(active.id, active.revision, draft), { success: "Dashboard saved", refresh: true });
    setBusy(false);
    if (res.ok) {
      setJustSaved(draft);
      setEditing(false);
      setConflict(false);
    } else if (res.error.includes("another device")) setConflict(true);
  };
  const reloadLatest = () => {
    setEditing(false);
    setConflict(false);
    router.refresh();
  };
  const reset = async () => {
    const ok = await confirm({
      title: "Reset this layout?",
      description: "The widgets go back to the default arrangement. Your tasks, events, habits and goals are not affected.",
      confirmLabel: "Reset layout",
      destructive: false,
    });
    if (!ok) return;
    const res = await save(() => resetLayout(active.id, active.revision), { success: "Layout reset", refresh: true });
    if (res.ok) setEditing(false);
    else if (res.error.includes("another device")) setConflict(true);
  };

  // ─── Layout management ────────────────────────────────────────────────────
  const switchTo = (id: string) => save(() => setActiveLayout(id), { refresh: true });
  const duplicate = () => save(() => createLayout(`${active.name} copy`.slice(0, 60), { copyOf: active.id }), { success: "Layout duplicated", refresh: true });
  const removeLayout = async () => {
    const ok = await confirm({
      title: `Delete the “${active.name}” layout?`,
      description:
        layouts.length > 1
          ? "Only this arrangement is deleted. Your data is not affected."
          : "This is your only layout, so a fresh default layout will replace it. Your data is not affected.",
    });
    if (ok) await save(() => deleteLayout(active.id), { success: "Layout deleted", refresh: true });
  };

  return (
    <div className="space-y-6">
      <header className="pt-2 md:pt-3">
        <p className="text-eyebrow text-secondary-foreground">
          {formatWeekday(data.today)}, {EYEBROW_DATE.format(parseISODate(data.today))}
        </p>
        <h1 className="text-display mt-3">
          {hello ?? "Hello"}, {name.split(/\s+/)[0]}.
        </h1>
        <p className="mt-2.5 text-[15px] text-secondary-foreground md:text-[17px]">{daySummary(data, mods)}</p>
      </header>

      {!editing && (
        <PageToolbar>
          <DropdownMenu>
            <DropdownMenuTrigger
              className="hidden h-10 max-w-48 items-center gap-2 rounded-lg border border-border bg-card px-3 text-[13.5px] font-medium hover:bg-muted pointer-coarse:h-11 md:flex"
              aria-label={`Layout: ${active.name}`}
              title="Dashboard layouts"
            >
              <LayoutGrid className="size-[18px] shrink-0 text-secondary-foreground" />
              <span className="hidden truncate xl:inline">{active.name}</span>
              <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-60">
              <DropdownMenuLabel>Dashboard layouts</DropdownMenuLabel>
              {layouts.map((l) => (
                <DropdownMenuItem key={l.id} onSelect={() => l.id !== active.id && switchTo(l.id)}>
                  {l.id === active.id ? <Check /> : <span className="size-4" />}
                  <span className="truncate">{l.name}</span>
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setLayoutDialog({ mode: "new" })}>
                <Plus /> New layout…
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={duplicate}>
                <Copy /> Duplicate
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setLayoutDialog({ mode: "rename" })}>
                <Pencil /> Rename…
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem destructive onSelect={removeLayout}>
                <Trash2 /> Delete layout
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <button
            type="button"
            onClick={startEditing}
            className="flex size-10 items-center justify-center gap-2 rounded-lg text-secondary-foreground hover:bg-muted hover:text-foreground md:h-10 md:w-auto md:border md:border-border md:bg-card md:px-3.5 md:text-[14px] md:font-medium md:text-foreground pointer-coarse:md:h-11"
            aria-label="Customise dashboard"
          >
            <SlidersHorizontal className="size-[18px]" />
            <span className="hidden md:inline">Customise</span>
          </button>
        </PageToolbar>
      )}

      {editing && (
        <div className="sticky top-14 z-20 flex flex-wrap items-center gap-2 rounded-lg border border-input/60 bg-elevated px-3 py-2 shadow-lift" role="toolbar" aria-label="Dashboard editing">
          <span className="mr-auto text-[13px] font-medium">
            Editing “{active.name}”
            <span className="ml-2 font-normal text-muted-foreground">
              {phone
                ? "Order on phones only; your desktop arrangement stays as it is."
                : "Use the arrows to reorder. Width and height change how much each widget shows."}
            </span>
          </span>
          <Button variant="outline" size="sm" onClick={() => setPicker(true)} disabled={draft.widgets.length >= MAX_WIDGETS}>
            <Plus /> Add widget
          </Button>
          <Button variant="ghost" size="sm" onClick={reset}>
            <RotateCcw /> Reset
          </Button>
          <Button variant="ghost" size="sm" onClick={cancel}>
            Cancel
          </Button>
          <Button size="sm" onClick={commit} loading={busy} disabled={!dirty}>
            Save
          </Button>
        </div>
      )}

      {conflict && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border border-warning/50 bg-warning-soft px-3 py-2 text-[13px] text-foreground">
          <span className="mr-auto">This layout was changed on another device, so your edit wasn&apos;t saved. Your edits are still on screen.</span>
          <Button size="sm" variant="outline" onClick={reloadLatest}>
            Discard mine and load latest
          </Button>
        </div>
      )}

      {!editing && visibleCount === 0 ? (
        <EmptyState
          icon={<LayoutGrid />}
          title="This layout has no widgets"
          description="Choose what appears here."
          action={<Button onClick={startEditing}>Edit dashboard</Button>}
        />
      ) : (
        <div
          className={cn(
            "grid grid-cols-2 gap-density-gap md:grid-cols-2 lg:grid-cols-3",
            // Tablets: layouts are arranged for three columns, so let smaller widgets fill gaps
            // the two-column grid creates. Desktop keeps the saved order and gaps exactly.
            !editing && "md:grid-flow-row-dense lg:grid-flow-row",
          )}
        >
          {list.map((w, i) => {
            const vis = widgetVisibility(w, mods);
            if (!editing && vis !== "visible") return null;
            const def = getWidgetDef(w.type);
            // Phones: summary tiles sit two to a row; everything else is full width.
            const tile = phone && !editing && PHONE_TILE_TYPES.has(w.type);
            const span = cn(
              tile ? "col-span-1" : "col-span-2",
              w.w === 3 ? "md:col-span-2 lg:col-span-3" : w.w === 2 ? "md:col-span-2" : "md:col-span-1",
              w.h === 2 && "md:row-span-2",
            );
            const size = widgetSize(w.w, w.h);
            // Data for widget types added since the page loaded arrives with the next server render.
            const notLoaded = vis === "visible" && !loadedTypes.includes(w.type) && DATA_WIDGET_TYPES.has(w.type);
            const needsSave = editing && notLoaded;
            if (!editing && notLoaded) {
              return (
                <div key={w.id} className={cn("min-w-0", span)}>
                  <Skeleton className="h-40 rounded-lg" />
                </div>
              );
            }
            return (
              <div key={w.id} className={cn("min-w-0", span, editing && "flex flex-col gap-1.5 rounded-xl border border-dashed border-input/70 p-1.5")}>
                {editing && (
                  <WidgetControls
                    label={def?.label ?? "Unknown widget"}
                    w={w.w}
                    h={w.h ?? 1}
                    minW={def?.minW ?? 1}
                    maxW={def?.maxW ?? 1}
                    maxH={def?.maxH ?? 1}
                    size={size}
                    first={i === 0}
                    last={i === list.length - 1}
                    phone={phone}
                    onMove={(d) => move(w.id, d)}
                    onResize={(n) => resize(w.id, n)}
                    onHeight={(n) => setHeight(w.id, n)}
                    onRemove={() => remove(w.id)}
                  />
                )}
                {vis === "visible" && !needsSave ? (
                  <div className={cn(editing ? "pointer-events-none flex-1 select-none opacity-90" : "h-full")} aria-hidden={editing || undefined}>
                    <WidgetBoundary label={def?.label ?? "This widget"}>{renderWidget(w.type, data, size, { w: w.w, phone: tile, captureLinks })}</WidgetBoundary>
                  </div>
                ) : (
                  <div className="flex min-h-28 flex-col items-center justify-center rounded-lg border border-dashed border-input/70 p-4 text-center text-[13px] text-muted-foreground">
                    <p className="font-medium text-foreground">{def?.label ?? "Widget from a newer version"}</p>
                    <p className="mt-1 text-xs">
                      {needsSave
                        ? "Save to load this widget's data."
                        : vis === "module-off"
                          ? `${getModule(def!.module).name} is turned off. This widget reappears when you turn it back on.`
                          : "This widget isn't available in this version. It's kept so nothing is lost."}
                    </p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <WidgetPicker open={picker} onOpenChange={setPicker} mods={mods} onAdd={add} existing={draft.widgets.map((w) => w.type)} />
      <LayoutDialog state={layoutDialog} current={active} onClose={() => setLayoutDialog(null)} />
    </div>
  );
}

const SIZE_HINT = { small: "Summary", medium: "Preview", large: "Full" } as const;

function WidgetControls({
  label,
  w,
  h,
  minW,
  maxW,
  maxH,
  size,
  first,
  last,
  phone,
  onMove,
  onResize,
  onHeight,
  onRemove,
}: {
  label: string;
  w: 1 | 2 | 3;
  h: 1 | 2;
  minW: number;
  maxW: number;
  maxH: number;
  size: keyof typeof SIZE_HINT;
  first: boolean;
  last: boolean;
  phone: boolean;
  onMove: (d: -1 | 1) => void;
  onResize: (w: 1 | 2 | 3) => void;
  onHeight: (h: 1 | 2) => void;
  onRemove: () => void;
}) {
  const sizes = ([1, 2, 3] as const).filter((s) => s >= minW && s <= maxW);
  return (
    <div className="flex flex-wrap items-center gap-1 rounded-md bg-muted p-1" role="group" aria-label={`${label} controls`}>
      <span className="ml-1 min-w-24 flex-1 truncate text-xs font-medium">
        {label}
        {!phone && <span className="ml-1.5 font-normal text-secondary-foreground">· {SIZE_HINT[size]}</span>}
      </span>
      {/* Controls wrap together as one group, so a narrow widget never strands a single button. */}
      <div className="ml-auto flex items-center gap-1">
      <Button variant="ghost" size="icon-sm" onClick={() => onMove(-1)} disabled={first} aria-label={`Move ${label} earlier`}>
        <ArrowUp />
      </Button>
      <Button variant="ghost" size="icon-sm" onClick={() => onMove(1)} disabled={last} aria-label={`Move ${label} later`}>
        <ArrowDown />
      </Button>
      {!phone && sizes.length > 1 && (
        <SegmentedSize
          label={`${label} width`}
          value={w}
          options={sizes.map((s) => ({ value: s, short: `${s}`, long: s === 3 ? "Full width (3 columns)" : `${s} column${s > 1 ? "s" : ""} wide` }))}
          onChange={(v) => onResize(v as 1 | 2 | 3)}
          prefix="W"
        />
      )}
      {!phone && maxH === 2 && (
        <SegmentedSize
          label={`${label} height`}
          value={h}
          options={[
            { value: 1, short: "1", long: "1 row tall" },
            { value: 2, short: "2", long: "2 rows tall" },
          ]}
          onChange={(v) => onHeight(v as 1 | 2)}
          prefix="H"
        />
      )}
      <Button variant="ghost" size="icon-sm" onClick={onRemove} aria-label={`Remove ${label} from this layout`}>
        <X />
      </Button>
      </div>
    </div>
  );
}

function SegmentedSize({
  label,
  value,
  options,
  onChange,
  prefix,
}: {
  label: string;
  value: number;
  options: { value: number; short: string; long: string }[];
  onChange: (v: number) => void;
  prefix: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex items-center rounded bg-muted p-0.5">
      <span aria-hidden className="px-1 text-[10px] font-semibold text-secondary-foreground">
        {prefix}
      </span>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          aria-label={o.long}
          title={o.long}
          onClick={() => onChange(o.value)}
          className={cn(
            "relative h-6 w-6 rounded text-[11px] font-semibold text-secondary-foreground pointer-coarse:after:absolute pointer-coarse:after:-inset-2",
            value === o.value && "bg-card text-foreground shadow-soft ring-1 ring-input",
          )}
        >
          {o.short}
        </button>
      ))}
    </div>
  );
}

function WidgetPicker({
  open,
  onOpenChange,
  mods,
  onAdd,
  existing,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  mods: ReturnType<typeof resolveModules>;
  onAdd: (type: string) => void;
  existing: string[];
}) {
  const available = WIDGET_TYPES.filter((w) => mods.find((m) => m.id === w.module)?.active);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Add a widget" description="Widgets from modules you've turned off aren't listed.">
        <ul className="grid gap-2 sm:grid-cols-2">
          {available.map((w) => (
            <li key={w.type}>
              <button
                type="button"
                onClick={() => onAdd(w.type)}
                className="flex h-full w-full flex-col items-start rounded-md border border-input/60 px-3 py-2 text-left transition-colors hover:bg-muted"
              >
                <span className="text-[13px] font-medium">{w.label}</span>
                <span className="text-xs text-muted-foreground">{w.description}</span>
                {existing.includes(w.type) && <span className="mt-1 text-[11px] text-muted-foreground">Already on this layout. Add another?</span>}
              </button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

function LayoutDialog({ state, current, onClose }: { state: null | { mode: "new" } | { mode: "rename" }; current: LayoutRow; onClose: () => void }) {
  const save = useSave();
  const [name, setName] = React.useState("");
  const [source, setSource] = React.useState<string>("default");
  const [error, setError] = React.useState<string>();
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    if (state) {
      setName(state.mode === "rename" ? current.name : "");
      setSource("default");
      setError(undefined);
    }
  }, [state, current.name]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError("Give the layout a name.");
    setBusy(true);
    const res =
      state?.mode === "rename"
        ? await save(() => renameLayout(current.id, name), { success: "Layout renamed", refresh: true })
        : await save(
            () =>
              createLayout(
                name,
                source === "default" ? { blank: true } : source === "copy" ? { copyOf: current.id } : { preset: source },
              ),
            { success: "Layout created", refresh: true },
          );
    setBusy(false);
    if (res.ok) onClose();
    else setError(res.error);
  };

  return (
    <Dialog open={!!state} onOpenChange={(o) => !o && onClose()}>
      {state && (
        <DialogContent title={state.mode === "rename" ? "Rename layout" : "New layout"} description={state.mode === "new" ? "Layouts are starting points; you can change every widget afterwards." : undefined}>
          <form onSubmit={submit} className="space-y-4" noValidate>
            <Field label="Name" htmlFor="layout-name" error={error}>
              <Input id="layout-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoFocus aria-invalid={!!error} placeholder="e.g. Shoot week" />
            </Field>
            {state.mode === "new" && (
              <Field label="Start from">
                <div role="radiogroup" aria-label="Start from" className="grid gap-2 sm:grid-cols-2">
                  {[
                    { id: "default", name: "Default", description: `${defaultLayoutConfig().widgets.length} essentials` },
                    { id: "copy", name: `Copy of “${current.name}”`, description: "Same widgets and sizes" },
                    ...LAYOUT_PRESETS.map((p) => ({ id: p.id, name: p.name, description: p.description })),
                  ].map((o) => (
                    <button
                      key={o.id}
                      type="button"
                      role="radio"
                      aria-checked={source === o.id}
                      onClick={() => setSource(o.id)}
                      className={cn("rounded-md border px-3 py-2 text-left", source === o.id ? "border-foreground/60 bg-accent-soft" : "border-input/60 hover:bg-muted")}
                    >
                      <span className="block truncate text-[13px] font-medium">{o.name}</span>
                      <span className="block text-xs text-muted-foreground">{o.description}</span>
                    </button>
                  ))}
                </div>
              </Field>
            )}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" loading={busy}>
                {state.mode === "rename" ? "Rename" : "Create layout"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      )}
    </Dialog>
  );
}
