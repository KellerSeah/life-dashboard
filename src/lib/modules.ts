import { z } from "zod";
import {
  BookOpen,
  Bot,
  Briefcase,
  Calendar,
  CalendarRange,
  Camera,
  Clapperboard,
  Compass,
  GraduationCap,
  History,
  LayoutDashboard,
  LineChart,
  ListChecks,
  NotebookPen,
  Repeat,
  Settings,
  Sun,
  Target,
  Wallet,
  Workflow,
  type LucideIcon,
} from "lucide-react";

/**
 * Module registry: the single source of truth for every section of the app.
 *
 * Navigation, the dashboard widget catalogue, onboarding presets, module
 * settings and page gating all read from here. Nothing else should hardcode
 * which modules exist or whether one is on. User choices are stored as
 * `ModulePref[]` in `user_settings.modules` and merged with this registry by
 * `resolveModules()`, which also validates them (unknown ids are dropped,
 * foundational modules can't be turned off, dependencies are honoured).
 */

/** Roadmap phase that is currently built. */
export const CURRENT_PHASE = 2;

export const MODULE_GROUPS = {
  core: "Core",
  productivity: "Productivity",
  creative: "Study & creative work",
  business: "Business & money",
  life: "Personal life",
  intelligence: "Intelligence",
} as const;
export type ModuleGroup = keyof typeof MODULE_GROUPS;

type ModuleDef = {
  id: string;
  name: string;
  description: string;
  icon: LucideIcon;
  href: string;
  group: ModuleGroup;
  /** Roadmap phase the module ships in; later phases show as "Soon". */
  phase: number;
  /** Foundational modules are always on (account, security and data must stay reachable). */
  foundational?: boolean;
  /** Other modules this one needs. It is treated as off while any of them is off. */
  dependsOn?: readonly string[];
  /** Holds data treated as sensitive: never shared or sent to AI by default. */
  sensitive?: boolean;
  /** Schema of the module's own settings. Every field needs a default. */
  configSchema?: z.ZodObject;
};

export const MODULES = [
  { id: "home", name: "Dashboard", description: "Your workspace: the widgets you choose, arranged your way.", icon: LayoutDashboard, href: "/", group: "core", phase: 1, foundational: true },
  { id: "my-day", name: "My Day", description: "A focused plan for today: tasks, events and habits.", icon: Sun, href: "/my-day", group: "productivity", phase: 2, dependsOn: ["tasks"] },
  {
    id: "planner",
    name: "Weekly Planner",
    description: "Plan the week: tasks, priorities, goals, activities and reflection.",
    icon: CalendarRange,
    href: "/planner",
    group: "productivity",
    phase: 1,
    configSchema: z.object({ defaultView: z.enum(["week", "day", "category"]).default("week") }),
  },
  { id: "tasks", name: "Tasks", description: "Every task: today, upcoming, overdue, unplanned and done.", icon: ListChecks, href: "/tasks", group: "productivity", phase: 2 },
  { id: "calendar", name: "Calendar", description: "Events and due dates in month, week and agenda views.", icon: Calendar, href: "/calendar", group: "productivity", phase: 2 },
  { id: "habits", name: "Habits", description: "Routines on your schedule, with check-ins and history.", icon: Repeat, href: "/habits", group: "productivity", phase: 2, sensitive: true },
  { id: "goals", name: "Goals", description: "Yearly, quarterly and open goals with milestones.", icon: Target, href: "/goals", group: "productivity", phase: 2, sensitive: true },
  { id: "student-hub", name: "Student Hub", description: "Terms, modules, timetable and assignments.", icon: GraduationCap, href: "/student", group: "creative", phase: 3 },
  { id: "creative-studio", name: "Creative Studio", description: "Productions from development to delivery.", icon: Clapperboard, href: "/studio", group: "creative", phase: 3 },
  { id: "equipment", name: "Equipment", description: "Gear inventory, kits and maintenance.", icon: Camera, href: "/equipment", group: "creative", phase: 3, sensitive: true },
  { id: "freelance", name: "Freelance", description: "Clients, bookings, quotes and payments.", icon: Briefcase, href: "/freelance", group: "business", phase: 4, sensitive: true },
  { id: "finance", name: "Finance", description: "Income, spending, budgets and savings goals.", icon: Wallet, href: "/finance", group: "business", phase: 4, sensitive: true },
  { id: "library", name: "Knowledge Library", description: "Notes, reading lists and research.", icon: BookOpen, href: "/library", group: "life", phase: 5 },
  { id: "journal", name: "Journal", description: "Private daily entries and reflections.", icon: NotebookPen, href: "/journal", group: "life", phase: 5, sensitive: true },
  { id: "bucket-list", name: "Bucket List", description: "Places, experiences and challenges.", icon: Compass, href: "/bucket-list", group: "life", phase: 5 },
  { id: "timeline", name: "Life Timeline", description: "Milestones and memories in order.", icon: History, href: "/timeline", group: "life", phase: 5 },
  { id: "ai-assistant", name: "AI Assistant", description: "Optional help grounded in data you allow.", icon: Bot, href: "/assistant", group: "intelligence", phase: 7 },
  { id: "insights", name: "Insights", description: "Trends across your weeks, quarters and years.", icon: LineChart, href: "/insights", group: "intelligence", phase: 7 },
  { id: "automations", name: "Automations", description: "Rules that run with your approval.", icon: Workflow, href: "/automations", group: "intelligence", phase: 7 },
  { id: "settings", name: "Settings", description: "Account, security, appearance, modules and data.", icon: Settings, href: "/settings", group: "core", phase: 1, foundational: true },
] as const satisfies readonly ModuleDef[];

export type ModuleId = (typeof MODULES)[number]["id"];
export type Module = ModuleDef & { id: ModuleId };

const BY_ID = new Map<string, Module>(MODULES.map((m) => [m.id, m as Module]));

export const isModuleId = (id: unknown): id is ModuleId => typeof id === "string" && BY_ID.has(id);
export const getModule = (id: ModuleId): Module => BY_ID.get(id)!;
export const isAvailable = (m: Module) => m.phase <= CURRENT_PHASE;

/** What is stored per module (in the user's order). */
export type ModulePref = { id: string; enabled: boolean; config?: Record<string, unknown> };

export type ResolvedModule = Module & {
  /** The user's switch. */
  enabled: boolean;
  /** On, and every dependency on too. This is what the app acts on. */
  active: boolean;
  /** Built in the current phase (otherwise shown as "Soon"). */
  available: boolean;
  config: Record<string, unknown>;
};

function parseConfig(m: Module, raw: unknown): Record<string, unknown> {
  if (!m.configSchema) return {};
  const parsed = m.configSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : m.configSchema.parse({});
}

/**
 * Merges saved preferences with the registry: keeps the user's order, drops
 * unknown or duplicate ids, appends modules added since, forces foundational
 * modules on, validates per-module config and applies dependencies.
 */
export function resolveModules(saved: ModulePref[] | null | undefined): ResolvedModule[] {
  const seen = new Set<string>();
  const ordered: { m: Module; pref?: ModulePref }[] = [];
  for (const pref of saved ?? []) {
    const m = BY_ID.get(pref?.id);
    if (!m || seen.has(m.id)) continue;
    seen.add(m.id);
    ordered.push({ m, pref });
  }
  for (const m of MODULES) if (!seen.has(m.id)) ordered.push({ m: m as Module });

  const enabled = new Map<string, boolean>(
    ordered.map(({ m, pref }) => [m.id, m.foundational ? true : typeof pref?.enabled === "boolean" ? pref.enabled : true]),
  );
  const isActive = (id: string, trail = new Set<string>()): boolean => {
    if (!enabled.get(id) || trail.has(id)) return false;
    trail.add(id);
    return (BY_ID.get(id)?.dependsOn ?? []).every((d) => isActive(d, trail));
  };

  return ordered.map(({ m, pref }) => ({
    ...m,
    enabled: enabled.get(m.id)!,
    active: isActive(m.id),
    available: isAvailable(m),
    config: parseConfig(m, pref?.config),
  }));
}

/** Serialises resolved modules back to the stored shape. */
export function toPrefs(mods: Pick<ResolvedModule, "id" | "enabled" | "config">[]): ModulePref[] {
  return mods.map((m) => (Object.keys(m.config ?? {}).length ? { id: m.id, enabled: m.enabled, config: m.config } : { id: m.id, enabled: m.enabled }));
}

export function isModuleActive(mods: ResolvedModule[], id: ModuleId): boolean {
  return mods.find((m) => m.id === id)?.active ?? false;
}

export function moduleConfig<T extends Record<string, unknown>>(mods: ResolvedModule[], id: ModuleId): T {
  return (mods.find((m) => m.id === id)?.config ?? {}) as T;
}

/** Modules a user can open from the navigation and choose as a start page. */
export const landingCandidates = (mods: ResolvedModule[]) => mods.filter((m) => m.active && m.available && m.id !== "settings");

/** Where to send the user after sign-in. Falls back to Home if the chosen page is off or not built. */
export function landingHref(mods: ResolvedModule[], landing: string | null | undefined): string {
  const m = landingCandidates(mods).find((x) => x.id === landing);
  return m?.href ?? "/";
}

// ─── Navigation (Design 2.0) ────────────────────────────────────────────────
//
// The sidebar groups modules into sections. Sections are derived here, not
// stored: the user's saved order (resolveModules) is kept *within* each
// section, so no stored preference changes. Modules from later phases fall
// into a section named after their registry group when they ship.

const NAV_SECTION_OF: Partial<Record<ModuleId, "workspace" | "productivity">> = {
  home: "workspace",
  "my-day": "workspace",
  planner: "workspace",
  tasks: "productivity",
  calendar: "productivity",
  habits: "productivity",
  goals: "productivity",
};

export type NavSection = { id: string; label: string; items: ResolvedModule[] };

/** Navigable modules (on and built, excluding Settings) in sidebar sections, user order kept within each. */
export function navSections(mods: ResolvedModule[]): NavSection[] {
  const sections = new Map<string, NavSection>([
    ["workspace", { id: "workspace", label: "Workspace", items: [] }],
    ["productivity", { id: "productivity", label: "Productivity", items: [] }],
  ]);
  for (const m of landingCandidates(mods)) {
    const key = NAV_SECTION_OF[m.id] ?? m.group;
    if (!sections.has(key)) sections.set(key, { id: key, label: MODULE_GROUPS[m.group], items: [] });
    sections.get(key)!.items.push(m);
  }
  return [...sections.values()].filter((s) => s.items.length);
}

/** Bottom-bar slots a user chooses (quick capture and More are fixed). */
export const MOBILE_NAV_SLOTS = 3;
export const DEFAULT_MOBILE_NAV: ModuleId[] = ["home", "my-day", "calendar"];

/**
 * The bottom bar's destinations: the stored choice with unknown, duplicate,
 * off or unbuilt modules dropped, topped up from the defaults and then the
 * remaining navigable modules, so a turned-off module never leaves a dead
 * button. Always returns up to MOBILE_NAV_SLOTS modules.
 */
export function resolveMobileNav(mods: ResolvedModule[], stored: readonly string[] | null | undefined): ResolvedModule[] {
  const eligible = landingCandidates(mods);
  const byId = new Map(eligible.map((m) => [m.id as string, m]));
  const out: ResolvedModule[] = [];
  for (const id of [...(stored ?? []), ...DEFAULT_MOBILE_NAV, ...eligible.map((m) => m.id)]) {
    const m = byId.get(id);
    if (m && !out.includes(m)) out.push(m);
    if (out.length === MOBILE_NAV_SLOTS) break;
  }
  return out;
}

// ─── Workspace presets (onboarding) ─────────────────────────────────────────
//
// Refinement 1.3: a workspace preset chooses which modules (and so which
// navigation items and dashboard widgets) start switched on. It never
// arranges the dashboard (that's a layout preset, src/lib/dashboard.ts) and
// never touches appearance. Descriptions name only what exists today; modules
// from later phases are listed as "as they arrive", never as features.
// Freelance and Finance presets are added when those modules ship.

const ALWAYS: ModuleId[] = ["home", "settings", "planner"];

export const PRESETS = [
  {
    id: "personal",
    name: "Personal",
    description: "Tasks, My Day, calendar, habits, goals and the weekly planner. Journal joins as it arrives.",
    modules: [...ALWAYS, "my-day", "tasks", "calendar", "habits", "goals", "journal"],
  },
  {
    id: "student",
    name: "Student",
    description: "Tasks, calendar, habits, goals and weekly planning. Student Hub and the library join as they arrive.",
    modules: [...ALWAYS, "my-day", "tasks", "calendar", "habits", "goals", "student-hub", "library", "journal"],
  },
  {
    id: "filmmaker",
    name: "Filmmaker",
    description: "Tasks, calendar, goals and weekly planning. Creative Studio, Equipment and Freelance join as they arrive.",
    modules: [...ALWAYS, "my-day", "tasks", "calendar", "goals", "creative-studio", "equipment", "freelance", "library"],
  },
  {
    id: "photographer",
    name: "Photographer",
    description: "Tasks, calendar and weekly planning. Creative Studio, Equipment, Freelance and Finance join as they arrive.",
    modules: [...ALWAYS, "my-day", "tasks", "calendar", "creative-studio", "equipment", "freelance", "finance"],
  },
  {
    id: "post-production",
    name: "Post-production",
    description: "Tasks, calendar and weekly planning. Creative Studio, Freelance and the library join as they arrive.",
    modules: [...ALWAYS, "my-day", "tasks", "calendar", "creative-studio", "freelance", "library"],
  },
  {
    id: "all-round",
    name: "All-round creative",
    description: "Every module: all of today's, plus each new one as it arrives.",
    modules: MODULES.map((m) => m.id),
  },
] as const satisfies readonly { id: string; name: string; description: string; modules: readonly ModuleId[] }[];

/** How many of these modules exist today (the rest switch on as they ship). */
export function availableModuleCount(ids: readonly string[]): number {
  return ids.filter((id) => {
    const m = BY_ID.get(id);
    return !!m && isAvailable(m as Module) && !m.foundational;
  }).length;
}

export type PresetId = (typeof PRESETS)[number]["id"];
export const isPresetId = (id: unknown): id is PresetId => PRESETS.some((p) => p.id === id);

/** Module preferences for a preset, in registry order. */
export function presetModules(id: PresetId): ModulePref[] {
  const on = new Set<string>(PRESETS.find((p) => p.id === id)!.modules);
  return MODULES.map((m) => ({ id: m.id, enabled: on.has(m.id) }));
}
