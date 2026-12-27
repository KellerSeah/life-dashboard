"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { ArrowLeft, ArrowRight, Check, Clapperboard, Camera, Film, GraduationCap, Layers, User } from "lucide-react";
import type { WorkspacePrefs } from "@/lib/auth/session";
import {
  availableModuleCount,
  landingCandidates,
  landingHref,
  MODULE_GROUPS,
  MODULES,
  PRESETS,
  presetModules,
  resolveModules,
  toPrefs,
  type ModuleGroup,
  type PresetId,
  type ResolvedModule,
} from "@/lib/modules";
import { ACCENT_PRESETS, applyAccentToDocument, resolveAccent, THEMES, type AccentId, type ThemePref } from "@/lib/appearance";
import { BRAND } from "@/lib/brand";
import { completeOnboarding, skipOnboarding } from "@/lib/actions/workspace";
import { cn } from "@/lib/utils";
import { useSave } from "@/components/layout/save-status";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Select } from "@/components/ui/form";
import { Badge, Switch } from "@/components/ui/misc";

const PRESET_ICONS: Record<PresetId, React.ComponentType<{ className?: string }>> = {
  personal: User,
  student: GraduationCap,
  filmmaker: Clapperboard,
  photographer: Camera,
  "post-production": Film,
  "all-round": Layers,
};

const STEPS = ["Starting point", "Modules", "Look & start page"] as const;

export function WelcomeFlow({ name, workspace }: { name: string; workspace: WorkspacePrefs }) {
  const router = useRouter();
  const save = useSave();
  const { setTheme } = useTheme();

  const [step, setStep] = React.useState(0);
  const [preset, setPreset] = React.useState<PresetId | null>(
    PRESETS.some((p) => p.id === workspace.preset) ? (workspace.preset as PresetId) : null,
  );
  const [mods, setMods] = React.useState<ResolvedModule[]>(() => resolveModules(workspace.modules));
  const [theme, setThemeChoice] = React.useState<ThemePref>(workspace.appearance.theme);
  const [accent, setAccent] = React.useState<AccentId>(workspace.appearance.accent);
  const [landing, setLanding] = React.useState(workspace.landingPage);
  const [busy, setBusy] = React.useState<"finish" | "skip" | null>(null);

  // Theme and accent are previewed live; if setup is left without finishing,
  // put the saved ones back.
  const finished = React.useRef(false);
  React.useEffect(() => {
    const saved = workspace.appearance;
    return () => {
      if (finished.current) return;
      applyAccentToDocument(saved);
      setTheme(saved.theme);
    };
  }, [workspace.appearance, setTheme]);

  const choosePreset = (id: PresetId) => {
    setPreset(id);
    setMods(resolveModules(presetModules(id)));
  };

  const toggle = (id: string, enabled: boolean) =>
    setMods((ms) => resolveModules(toPrefs(ms.map((m) => (m.id === id ? { ...m, enabled } : m)))));

  const candidates = landingCandidates(mods);
  const effectiveLanding = candidates.some((m) => m.id === landing) ? landing : "home";

  const previewAccent = (id: AccentId) => {
    setAccent(id);
    applyAccentToDocument({ accent: id, accentCustom: null });
  };
  const previewTheme = (t: ThemePref) => {
    setThemeChoice(t);
    setTheme(t);
  };

  const finish = async () => {
    setBusy("finish");
    const res = await save(
      () =>
        completeOnboarding({
          preset,
          modules: toPrefs(mods),
          appearance: accent === "custom" ? { theme } : { theme, accent },
          landingPage: effectiveLanding,
        }),
      { success: "Your workspace is ready" },
    );
    setBusy(null);
    if (res.ok) {
      finished.current = true;
      router.push(landingHref(mods, effectiveLanding));
    }
  };

  const skip = async () => {
    setBusy("skip");
    const res = await save(() => skipOnboarding());
    setBusy(null);
    if (res.ok) router.push("/");
  };

  const groups = Object.keys(MODULE_GROUPS) as ModuleGroup[];
  // Re-running setup on an existing workspace: say what Finish will change.
  const changes = React.useMemo(() => {
    const before = resolveModules(workspace.modules).filter((m) => m.available && !m.foundational);
    const now = new Map(mods.map((m) => [m.id, m.enabled]));
    const off = before.filter((m) => m.enabled && now.get(m.id) === false).map((m) => m.name);
    const on = before.filter((m) => !m.enabled && now.get(m.id) === true).map((m) => m.name);
    return [...(off.length ? [`turns off ${off.join(", ")}`] : []), ...(on.length ? [`turns on ${on.join(", ")}`] : [])];
  }, [workspace.modules, mods]);

  return (
    <div className="mx-auto max-w-3xl space-y-8 pb-10 pt-4">
      <div className="space-y-2">
        <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Welcome, {name}</p>
        <h1 className="font-display text-[30px] font-medium leading-tight tracking-tight sm:text-[36px]">
          Make {BRAND.name} yours
        </h1>
        <p className="max-w-xl text-sm text-muted-foreground">
          Pick a starting point, then fine-tune it. Nothing here is locked in: change any of it later in Settings.
        </p>
      </div>

      <ol className="flex flex-wrap gap-2" aria-label="Setup steps">
        {STEPS.map((label, i) => (
          <li key={label}>
            <button
              type="button"
              onClick={() => setStep(i)}
              aria-current={step === i ? "step" : undefined}
              className={cn(
                "flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium transition-colors",
                step === i ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:text-foreground",
              )}
            >
              <span className="tabular">{i + 1}</span> {label}
            </button>
          </li>
        ))}
      </ol>

      {step === 0 && (
        <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Starting point">
          {PRESETS.map((p) => {
            const Icon = PRESET_ICONS[p.id];
            const active = preset === p.id;
            return (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => choosePreset(p.id)}
                className={cn(
                  "group flex items-start gap-3 rounded-lg border bg-card p-4 text-left shadow-soft transition-[border,box-shadow]",
                  active ? "border-accent ring-2 ring-accent/25" : "border-border hover:border-input",
                )}
              >
                <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", active ? "bg-accent text-accent-foreground" : "bg-muted text-muted-foreground")}>
                  <Icon className="size-4" />
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-2 text-sm font-medium">
                    {p.name} {active && <Check className="size-3.5 text-accent" />}
                  </span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{p.description}</span>
                  <span className="mt-2 block text-[11px] text-muted-foreground">
                    {availableModuleCount(p.modules)} modules available now
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}

      {step === 1 && (
        <div className="space-y-5">
          <p className="text-sm text-muted-foreground">
            {preset ? "Your starting point turned these on. " : ""}Switch modules on or off. Modules marked Soon arrive in a
            later phase of the build and appear in your sidebar as they ship.
          </p>
          {groups.map((g) => {
            const inGroup = MODULES.filter((m) => m.group === g).map((m) => mods.find((x) => x.id === m.id)!);
            return (
              <Card key={g} className="p-1">
                <p className="px-4 pb-1 pt-3 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{MODULE_GROUPS[g]}</p>
                <ul className="divide-y divide-border">
                  {inGroup.map((m) => {
                    const Icon = m.icon;
                    return (
                      <li key={m.id} className="flex items-center gap-3 px-4 py-2.5">
                        <Icon className="size-4 shrink-0 text-muted-foreground" />
                        <div className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-1.5 text-[13.5px] font-medium">
                            {m.name} {!m.available && <Badge>Soon</Badge>}
                          </span>
                          <span className="block truncate text-xs text-muted-foreground">{m.description}</span>
                        </div>
                        {m.foundational ? (
                          <span className="text-[11px] text-muted-foreground">Always on</span>
                        ) : (
                          <Switch checked={m.enabled} onCheckedChange={(v) => toggle(m.id, v)} aria-label={`${m.name}`} />
                        )}
                      </li>
                    );
                  })}
                </ul>
              </Card>
            );
          })}
        </div>
      )}

      {step === 2 && (
        <Card className="space-y-6 p-5 sm:p-6">
          <Field label="Theme">
            <div role="radiogroup" aria-label="Theme" className="inline-flex rounded-lg bg-muted p-0.5">
              {THEMES.map((t) => (
                <button
                  key={t}
                  type="button"
                  role="radio"
                  aria-checked={theme === t}
                  onClick={() => previewTheme(t)}
                  className={cn(
                    "rounded-md px-3 py-1 text-xs font-medium capitalize text-muted-foreground",
                    theme === t && "bg-card text-foreground shadow-soft",
                  )}
                >
                  {t}
                </button>
              ))}
            </div>
          </Field>
          <Field label="Accent colour">
            <div role="radiogroup" aria-label="Accent colour" className="flex flex-wrap gap-2">
              {ACCENT_PRESETS.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  role="radio"
                  aria-checked={accent === a.id}
                  aria-label={a.label}
                  title={a.label}
                  onClick={() => previewAccent(a.id)}
                  className={cn(
                    "size-8 rounded-full ring-offset-2 ring-offset-card",
                    accent === a.id ? "ring-2 ring-foreground/70" : "hover:ring-2 hover:ring-border",
                  )}
                  style={{
                    background: `linear-gradient(135deg, ${resolveAccent({ accent: a.id, accentCustom: null }).light.accent} 50%, ${resolveAccent({ accent: a.id, accentCustom: null }).dark.accent} 50%)`,
                  }}
                />
              ))}
            </div>
          </Field>
          <Field label="Start page" htmlFor="welcome-landing" hint="Where you land after signing in." className="max-w-sm">
            <Select id="welcome-landing" value={effectiveLanding} onChange={(e) => setLanding(e.target.value)}>
              {candidates.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </Select>
          </Field>
        </Card>
      )}

      {workspace.onboarded && step === STEPS.length - 1 && changes.length > 0 && (
        <p className="rounded-lg bg-muted px-4 py-3 text-[13px] text-muted-foreground" role="status">
          <span className="font-medium text-foreground">This changes your current setup:</span> {changes.join("; ")}. Your
          data and dashboard widgets are kept; widgets of modules you turn off are hidden until you turn them back on.
        </p>
      )}

      <div className="flex flex-col-reverse gap-3 border-t border-border pt-5 sm:flex-row sm:items-center sm:justify-between">
        <Button variant="ghost" onClick={skip} loading={busy === "skip"} disabled={!!busy}>
          Skip for now
        </Button>
        <div className="flex gap-2">
          {step > 0 && (
            <Button variant="outline" onClick={() => setStep(step - 1)} disabled={!!busy}>
              <ArrowLeft /> Back
            </Button>
          )}
          {step < STEPS.length - 1 ? (
            <Button onClick={() => setStep(step + 1)} disabled={!!busy}>
              Continue <ArrowRight />
            </Button>
          ) : (
            <Button onClick={finish} loading={busy === "finish"} disabled={!!busy}>
              Finish setup
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
