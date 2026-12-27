"use client";

import * as React from "react";
import Link from "next/link";
import { useTheme } from "next-themes";
import { ArrowDown, ArrowUp, Check, Home, LayoutGrid, Lock, Paintbrush, RotateCcw, Sparkles } from "lucide-react";
import type { WorkspacePrefs } from "@/lib/auth/session";
import {
  getModule,
  landingCandidates,
  MODULE_GROUPS,
  resolveModules,
  toPrefs,
  type ResolvedModule,
} from "@/lib/modules";
import { ACCENT_PRESETS, applyAccentToDocument, DENSITIES, deriveAccent, HEX_RE, resolveAccent, type Appearance, type Density } from "@/lib/appearance";
import { resetWorkspace, saveModules, setLandingPage, updateAppearance } from "@/lib/actions/workspace";
import { cn } from "@/lib/utils";
import { useSave } from "@/components/layout/save-status";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { useConfirm } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/form";
import { Badge, Switch } from "@/components/ui/misc";

// ─── Appearance ─────────────────────────────────────────────────────────────

/** Applies a choice to <html> straight away; the server re-renders the same value after saving. */
function applyToDocument(patch: Partial<Appearance>, next: Appearance) {
  const el = document.documentElement;
  if (patch.accent !== undefined || patch.accentCustom !== undefined) applyAccentToDocument(next);
  if (patch.density) el.dataset.density = patch.density;
  if (patch.reducedMotion !== undefined) {
    if (patch.reducedMotion) el.dataset.motion = "reduce";
    else delete el.dataset.motion;
  }
}

export function AppearanceCard({ appearance }: { appearance: Appearance }) {
  const save = useSave();
  const [state, setState] = React.useState(appearance);
  React.useEffect(() => setState(appearance), [appearance]);
  const { resolvedTheme } = useTheme();
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);
  const mode = mounted && resolvedTheme === "light" ? "light" : "dark";
  const [custom, setCustom] = React.useState(appearance.accentCustom ?? "#3b82c4");
  const [customError, setCustomError] = React.useState<string>();

  const update = (patch: Partial<Appearance>) => {
    const next = { ...state, ...patch };
    setState(next);
    applyToDocument(patch, next);
    void save(() => updateAppearance(patch), { refresh: true });
  };

  const applyCustom = (value: string) => {
    const hex = value.trim().toLowerCase();
    if (!HEX_RE.test(hex)) return setCustomError("Enter a colour like #3b82c4.");
    setCustomError(undefined);
    setCustom(hex);
    update({ accent: "custom", accentCustom: hex });
  };

  const derivedCustom = HEX_RE.test(custom) ? deriveAccent(custom) : null;

  return (
    <Card>
      <CardHeader icon={<Paintbrush />} title="Appearance" description="Saved to your account and used on every device" />
      <CardBody className="space-y-5">
        <Field label="Theme">
          <div>
            <ThemeToggle />
          </div>
        </Field>

        <Field label="Accent colour" hint="Used for selection, focus and highlights. Text and status colours stay readable.">
          <div role="radiogroup" aria-label="Accent colour" className="flex flex-wrap items-center gap-2">
            {ACCENT_PRESETS.map((a) => {
              const active = state.accent === a.id;
              const swatch = resolveAccent({ accent: a.id, accentCustom: null })[mode].accent;
              return (
                <button
                  key={a.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  aria-label={a.label}
                  title={a.label}
                  onClick={() => update({ accent: a.id })}
                  className={cn(
                    "flex size-7 items-center justify-center rounded-full ring-offset-2 ring-offset-card transition-shadow",
                    active ? "ring-2 ring-foreground" : "ring-1 ring-border hover:ring-2 hover:ring-input",
                  )}
                  style={{ background: swatch }}
                >
                  {active && <Check className="size-3.5" strokeWidth={3} style={{ color: resolveAccent({ accent: a.id, accentCustom: null })[mode].on }} />}
                </button>
              );
            })}
            <span className="mx-1 h-5 w-px bg-border" aria-hidden />
            <button
              type="button"
              role="radio"
              aria-checked={state.accent === "custom"}
              onClick={() => applyCustom(custom)}
              className={cn(
                "flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium ring-offset-2 ring-offset-card",
                state.accent === "custom" ? "ring-2 ring-foreground" : "ring-1 ring-border hover:ring-input",
              )}
            >
              <span className="size-3.5 rounded-full" style={{ background: derivedCustom?.[mode].accent ?? "transparent" }} />
              Custom
            </button>
          </div>
        </Field>

        <div className="flex flex-wrap items-end gap-3">
          <Field label="Custom colour" htmlFor="accent-custom" error={customError} className="w-40">
            <div className="flex items-center gap-2">
              <input
                type="color"
                aria-label="Pick a custom colour"
                value={HEX_RE.test(custom) ? custom : "#3b82c4"}
                onChange={(e) => setCustom(e.target.value)}
                onBlur={(e) => applyCustom(e.target.value)}
                className="h-9 w-10 shrink-0 cursor-pointer rounded-md border border-input bg-card p-1"
              />
              <Input
                id="accent-custom"
                value={custom}
                maxLength={7}
                onChange={(e) => setCustom(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && applyCustom(custom)}
                aria-invalid={!!customError}
                className="font-mono text-xs"
              />
            </div>
          </Field>
          <Button variant="outline" size="sm" onClick={() => applyCustom(custom)}>
            Use colour
          </Button>
          {state.accent !== "neutral" && (
            <Button variant="ghost" size="sm" onClick={() => update({ accent: "neutral" })}>
              Reset to neutral
            </Button>
          )}
        </div>
        {derivedCustom?.adjusted && state.accent === "custom" && (
          <p className="text-xs text-muted-foreground">
            Adjusted slightly so text and controls stay readable (WCAG AA): {derivedCustom.light.accent} in light mode,{" "}
            {derivedCustom.dark.accent} in dark mode.
          </p>
        )}

        <Field label="Density">
          <div role="radiogroup" aria-label="Density" className="grid max-w-md grid-cols-3 rounded-lg bg-muted p-0.5">
            {DENSITIES.map((d) => (
              <button
                key={d.id}
                type="button"
                role="radio"
                aria-checked={state.density === d.id}
                onClick={() => update({ density: d.id as Density })}
                className={cn(
                  "rounded-md px-3 py-1.5 text-left text-xs text-muted-foreground transition-colors",
                  state.density === d.id && "bg-card text-foreground shadow-soft",
                )}
              >
                <span className="block font-medium">{d.label}</span>
                <span className="block text-[11px] text-muted-foreground">{d.description}</span>
              </button>
            ))}
          </div>
        </Field>

        <label className="flex items-start justify-between gap-4">
          <span>
            <span className="block text-[13px] font-medium">Reduce motion</span>
            <span className="block text-xs text-muted-foreground">
              Turns off animations. Your device&apos;s reduced-motion setting is always respected too.
            </span>
          </span>
          <Switch checked={state.reducedMotion} onCheckedChange={(v) => update({ reducedMotion: v })} aria-label="Reduce motion" />
        </label>
      </CardBody>
    </Card>
  );
}

// ─── Modules, sidebar order and start page ──────────────────────────────────

export function ModulesCard({ workspace }: { workspace: WorkspacePrefs }) {
  const save = useSave();
  const confirm = useConfirm();
  const [mods, setMods] = React.useState(() => resolveModules(workspace.modules));
  React.useEffect(() => setMods(resolveModules(workspace.modules)), [workspace.modules]);
  const [landing, setLanding] = React.useState(workspace.landingPage);
  React.useEffect(() => setLanding(workspace.landingPage), [workspace.landingPage]);

  const commit = (next: ResolvedModule[]) => {
    const resolved = resolveModules(toPrefs(next));
    setMods(resolved);
    if (!landingCandidates(resolved).some((m) => m.id === landing)) setLanding("home");
    void save(() => saveModules(toPrefs(resolved)), { refresh: true });
  };

  const toggle = (id: string, enabled: boolean) => commit(mods.map((m) => (m.id === id ? { ...m, enabled } : m)));
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= mods.length) return;
    const next = [...mods];
    [next[i], next[j]] = [next[j], next[i]];
    commit(next);
  };
  const setConfig = (id: string, config: Record<string, unknown>) =>
    commit(mods.map((m) => (m.id === id ? { ...m, config: { ...m.config, ...config } } : m)));

  const chooseLanding = (id: string) => {
    setLanding(id);
    void save(() => setLandingPage(id), { refresh: true });
  };

  const reset = async () => {
    const ok = await confirm({
      title: "Restore the default workspace?",
      description:
        "Modules, sidebar order, Home widgets, appearance and start page go back to their defaults. None of your tasks, notes or other data are touched.",
      confirmLabel: "Restore defaults",
      destructive: false,
    });
    if (ok) await save(() => resetWorkspace(), { success: "Workspace restored to defaults", refresh: true });
  };

  const enabledCount = mods.filter((m) => m.enabled && !m.foundational).length;
  const candidates = landingCandidates(mods);

  return (
    <Card id="modules" className="scroll-mt-24">
      <CardHeader
        icon={<LayoutGrid />}
        title="Modules"
        description="Sidebar, Home widgets and start page"
        action={
          <Button asChild variant="ghost" size="sm">
            <Link href="/welcome">
              <Sparkles /> Setup guide
            </Link>
          </Button>
        }
      />
      <CardBody className="space-y-6">
        <p className="-mt-1 text-sm text-muted-foreground">
          Choose what appears in your sidebar and on Home, and in what order. Turning a module off hides it but keeps its data.
        </p>
        <Field
          label="Start page"
          htmlFor="landing-page"
          hint="Where you land after signing in. Only modules that are on and available can be chosen."
          className="max-w-sm"
        >
          <Select id="landing-page" value={candidates.some((m) => m.id === landing) ? landing : "home"} onChange={(e) => chooseLanding(e.target.value)}>
            {candidates.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </Select>
        </Field>

        <div>
          <p className="mb-2 text-xs text-muted-foreground">
            {enabledCount} optional {enabledCount === 1 ? "module" : "modules"} on · Use the arrows to reorder the sidebar.
          </p>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {mods.map((m, i) => (
              <ModuleRow
                key={m.id}
                mod={m}
                first={i === 0}
                last={i === mods.length - 1}
                onToggle={(v) => toggle(m.id, v)}
                onMove={(dir) => move(i, dir)}
                onConfig={(c) => setConfig(m.id, c)}
                blockedBy={
                  m.enabled && !m.active
                    ? (m.dependsOn ?? []).filter((d) => !mods.find((x) => x.id === d)?.active).map((d) => getModule(d as never).name)
                    : []
                }
              />
            ))}
          </ul>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted/60 px-4 py-3">
          <p className="text-xs text-muted-foreground">
            Modules marked <span className="font-medium text-foreground">Soon</span> are on the roadmap. Turning them on now
            means they appear as soon as they&apos;re built.
          </p>
          <Button variant="outline" size="sm" onClick={reset}>
            <RotateCcw /> Restore defaults
          </Button>
        </div>
      </CardBody>
    </Card>
  );
}

function ModuleRow({
  mod,
  first,
  last,
  onToggle,
  onMove,
  onConfig,
  blockedBy,
}: {
  mod: ResolvedModule;
  blockedBy: string[];
  first: boolean;
  last: boolean;
  onToggle: (v: boolean) => void;
  onMove: (dir: -1 | 1) => void;
  onConfig: (c: Record<string, unknown>) => void;
}) {
  const Icon = mod.icon;

  return (
    <li className={cn("flex items-center gap-3 px-3 py-2.5", !mod.enabled && "opacity-70")}>
      <div className="flex shrink-0 flex-col">
        <button
          type="button"
          onClick={() => onMove(-1)}
          disabled={first}
          className="flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30 pointer-coarse:size-10"
          aria-label={`Move ${mod.name} up`}
        >
          <ArrowUp className="size-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onMove(1)}
          disabled={last}
          className="flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30 pointer-coarse:size-10"
          aria-label={`Move ${mod.name} down`}
        >
          <ArrowDown className="size-3.5" />
        </button>
      </div>
      <span className="hidden size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground sm:flex">
        <Icon className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
          <span className="text-[13.5px] font-medium">{mod.name}</span>
          {!mod.available && <Badge>Soon · phase {mod.phase}</Badge>}
          {mod.sensitive && <Badge tone="accent">Private data</Badge>}
          <span className="hidden text-[11px] text-muted-foreground sm:inline">{MODULE_GROUPS[mod.group]}</span>
        </div>
        <p className="line-clamp-2 text-xs text-muted-foreground sm:truncate">{mod.description}</p>
        {blockedBy.length > 0 && <p className="text-xs text-warning">Needs {blockedBy.join(", ")} to be on.</p>}
        {mod.id === "planner" && mod.active && (
          <Select
            aria-label="Weekly Planner opens in"
            className="mt-2 h-8 w-auto text-xs"
            value={String(mod.config.defaultView ?? "week")}
            onChange={(e) => onConfig({ defaultView: e.target.value })}
          >
            <option value="week">Opens in week view</option>
            <option value="day">Opens in day view</option>
            <option value="category">Opens by category</option>
          </Select>
        )}
      </div>
      {mod.foundational ? (
        <span className="flex shrink-0 items-center gap-1 text-[11px] text-muted-foreground" title="Always on">
          {mod.id === "home" ? <Home className="size-3.5" /> : <Lock className="size-3.5" />} Always on
        </span>
      ) : (
        <Switch
          className="shrink-0"
          checked={mod.enabled}
          onCheckedChange={onToggle}
          aria-label={`${mod.enabled ? "Turn off" : "Turn on"} ${mod.name}`}
        />
      )}
    </li>
  );
}
