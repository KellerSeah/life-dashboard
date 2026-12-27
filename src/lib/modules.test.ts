import { describe, expect, it } from "vitest";
import {
  availableModuleCount,
  isModuleActive,
  landingCandidates,
  landingHref,
  MODULES,
  moduleConfig,
  PRESETS,
  presetModules,
  resolveModules,
  toPrefs,
} from "./modules";
import { WIDGET_TYPES, widgetVisibility, defaultLayoutConfig } from "./dashboard";

const ids = (mods: readonly { id: string }[]) => mods.map((m) => m.id);

describe("module registry", () => {
  it("has unique ids and hrefs, and only foundational core modules", () => {
    expect(new Set(ids(MODULES)).size).toBe(MODULES.length);
    expect(new Set(MODULES.map((m) => m.href)).size).toBe(MODULES.length);
    expect(MODULES.filter((m) => "foundational" in m && m.foundational).map((m) => m.id).sort()).toEqual(["home", "settings"]);
  });

  it("only depends on modules that exist", () => {
    const known = new Set(ids(MODULES));
    for (const m of MODULES) for (const d of ("dependsOn" in m ? m.dependsOn : []) ?? []) expect(known.has(d), `${m.id} → ${d}`).toBe(true);
  });

  it("gives every widget a module and every preset known modules", () => {
    const known = new Set(ids(MODULES));
    for (const w of WIDGET_TYPES) expect(known.has(w.module), w.type).toBe(true);
    for (const p of PRESETS) for (const m of p.modules) expect(known.has(m), `${p.id} → ${m}`).toBe(true);
  });
});

describe("resolveModules", () => {
  it("defaults to every module on, in registry order", () => {
    const r = resolveModules(null);
    expect(ids(r)).toEqual(ids(MODULES));
    expect(r.every((m) => m.enabled && m.active)).toBe(true);
  });

  it("keeps the saved order and appends modules added later", () => {
    const r = resolveModules([{ id: "settings", enabled: true }, { id: "planner", enabled: true }]);
    expect(ids(r).slice(0, 2)).toEqual(["settings", "planner"]);
    expect(r).toHaveLength(MODULES.length);
  });

  it("drops unknown, duplicate and malformed entries", () => {
    const r = resolveModules([
      { id: "evil", enabled: true },
      { id: "planner", enabled: false },
      { id: "planner", enabled: true },
      // @ts-expect-error malformed stored data
      null,
      { id: "__proto__", enabled: true },
    ]);
    expect(ids(r)).not.toContain("evil");
    expect(ids(r).filter((i) => i === "planner")).toHaveLength(1);
    expect(r.find((m) => m.id === "planner")!.enabled).toBe(false);
  });

  it("never lets foundational modules be switched off", () => {
    const r = resolveModules([{ id: "home", enabled: false }, { id: "settings", enabled: false }]);
    expect(isModuleActive(r, "home")).toBe(true);
    expect(isModuleActive(r, "settings")).toBe(true);
  });

  it("treats a module as inactive while a dependency is off, without losing the switch", () => {
    const r = resolveModules([{ id: "tasks", enabled: false }, { id: "my-day", enabled: true }]);
    const myDay = r.find((m) => m.id === "my-day")!;
    expect(myDay.enabled).toBe(true);
    expect(myDay.active).toBe(false);
  });

  it("validates per-module config and falls back to defaults", () => {
    expect(moduleConfig(resolveModules([{ id: "planner", enabled: true, config: { defaultView: "day" } }]), "planner")).toEqual({ defaultView: "day" });
    expect(moduleConfig(resolveModules([{ id: "planner", enabled: true, config: { defaultView: "evil" } }]), "planner")).toEqual({ defaultView: "week" });
    expect(moduleConfig(resolveModules(null), "home")).toEqual({});
  });

  it("round-trips through toPrefs", () => {
    const r = resolveModules([{ id: "goals", enabled: false }]);
    expect(resolveModules(toPrefs(r))).toEqual(r);
  });
});

describe("start page and widgets", () => {
  it("only offers start pages that are on and built", () => {
    const r = resolveModules(MODULES.map((m) => ({ id: m.id, enabled: m.id === "home" || m.id === "settings" })));
    expect(ids(landingCandidates(r))).toEqual(["home"]);
    expect(ids(landingCandidates(resolveModules(null)))).toEqual(["home", "my-day", "planner", "tasks", "calendar", "habits", "goals"]);
  });

  it("falls back to Home when the chosen start page is off, unknown or not built", () => {
    expect(landingHref(resolveModules(null), "planner")).toBe("/planner");
    expect(landingHref(resolveModules([{ id: "planner", enabled: false }]), "planner")).toBe("/");
    expect(landingHref(resolveModules(null), "calendar")).toBe("/calendar");
    expect(landingHref(resolveModules(null), "finance")).toBe("/"); // not built yet
    expect(landingHref(resolveModules(null), "settings")).toBe("/");
    expect(landingHref(resolveModules(null), "//evil.example")).toBe("/");
  });

  it("hides a module's widgets when the module is off, without dropping them", () => {
    const cfg = defaultLayoutConfig();
    const off = resolveModules([{ id: "goals", enabled: false }]);
    const goals = cfg.widgets.find((w) => w.type === "goals")!;
    expect(widgetVisibility(goals, off)).toBe("module-off");
    expect(widgetVisibility(goals, resolveModules(null))).toBe("visible");
    expect(widgetVisibility({ id: "abcdef", type: "future-widget", w: 1 }, off)).toBe("unsupported");
  });

  it("builds presets with foundational modules on", () => {
    for (const p of PRESETS) {
      const r = resolveModules(presetModules(p.id));
      expect(isModuleActive(r, "home") && isModuleActive(r, "settings"), p.id).toBe(true);
    }
    expect(resolveModules(presetModules("student")).find((m) => m.id === "freelance")!.enabled).toBe(false);
  });

  it("offers the approved workspace presets, each with modules that exist today", () => {
    expect(PRESETS.map((p) => p.name)).toEqual(["Personal", "Student", "Filmmaker", "Photographer", "Post-production", "All-round creative"]);
    for (const p of PRESETS) expect(availableModuleCount(p.modules), p.id).toBeGreaterThan(0);
    expect(PRESETS.some((p) => /freelance|finance/i.test(p.name))).toBe(false); // added when those modules ship
  });
});

describe("Design 2.0 navigation", () => {
  it("groups navigation into Workspace and Productivity, keeping the user's order within a section", async () => {
    const { navSections } = await import("./modules");
    const mods = resolveModules([
      { id: "tasks", enabled: true },
      { id: "planner", enabled: true },
      { id: "goals", enabled: true },
      { id: "home", enabled: true },
      { id: "my-day", enabled: true },
      { id: "calendar", enabled: false },
    ]);
    const sections = navSections(mods);
    expect(sections.map((s) => s.label)).toEqual(["Workspace", "Productivity"]);
    expect(ids(sections[0].items)).toEqual(["planner", "home", "my-day"]);
    expect(ids(sections[1].items)).toEqual(expect.arrayContaining(["tasks", "goals"]));
    expect(ids(sections[1].items).indexOf("tasks")).toBeLessThan(ids(sections[1].items).indexOf("goals"));
    expect(ids(sections.flatMap((s) => s.items))).not.toContain("calendar");
    expect(ids(sections.flatMap((s) => s.items))).not.toContain("settings");
  });

  it("resolves bottom-bar destinations, replacing off or unknown ones", async () => {
    const { resolveMobileNav, DEFAULT_MOBILE_NAV } = await import("./modules");
    expect(ids(resolveMobileNav(resolveModules(null), null))).toEqual(DEFAULT_MOBILE_NAV);
    const calendarOff = resolveModules([{ id: "calendar", enabled: false }]);
    const nav = ids(resolveMobileNav(calendarOff, ["calendar", "nope", "tasks", "tasks"]));
    expect(nav).not.toContain("calendar");
    expect(nav[0]).toBe("tasks");
    expect(nav).toHaveLength(3);
    expect(new Set(nav).size).toBe(3);
  });
});
