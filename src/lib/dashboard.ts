import { z } from "zod";
import type { WidgetPref } from "@/lib/db/schema";
import { isModuleActive, type ModuleId, type ResolvedModule } from "@/lib/modules";

/**
 * Dashboard model: widget registry + versioned layout documents.
 *
 * A layout (row in `dashboard_layouts`) holds an ordered list of widget
 * *instances* — each with its own id, a registered `type`, a desktop width in
 * grid columns and validated settings — plus an optional separate order for
 * phones, so rearranging on a phone never disturbs the desktop arrangement.
 *
 * Instances whose type is unknown (e.g. from a newer build) or whose module is
 * turned off are kept in the document and simply not rendered; they reappear
 * when the module is turned back on. Nothing is silently discarded.
 */

/**
 * Layout document version. v2 (Design 2.0, decision D2) adds an optional row
 * span `h` per widget. Documents are written as v1 unless a widget actually
 * uses h: 2, so a rollback to a pre-2.0 build still reads unchanged layouts.
 */
export const LAYOUT_VERSION = 2;
export const MAX_LAYOUTS = 12;
export const MAX_WIDGETS = 24;
/** Desktop grid columns (tablet uses 2, phones 1). */
export const GRID_COLUMNS = 3;

type WidgetDef = {
  type: string;
  label: string;
  description: string;
  module: ModuleId;
  /** Allowed desktop widths in columns. */
  minW: 1 | 2 | 3;
  maxW: 1 | 2 | 3;
  defaultW: 1 | 2 | 3;
  /** Tallest supported row span (1 = single height only). */
  maxH?: 1 | 2;
};

/** Presentation level from a widget's footprint: small = summary, medium = preview, large = interaction. */
export type WidgetSize = "small" | "medium" | "large";
export function widgetSize(w: number, h: number = 1): WidgetSize {
  const area = w * h;
  return area >= 4 || w >= 3 ? "large" : area >= 2 ? "medium" : "small";
}

export const WIDGET_TYPES = [
  { type: "today", label: "Today", description: "Tasks planned or due today", module: "tasks", minW: 1, maxW: 2, defaultW: 1, maxH: 2 },
  { type: "agenda", label: "Agenda", description: "Upcoming events and due dates", module: "calendar", minW: 1, maxW: 2, defaultW: 1, maxH: 2 },
  { type: "habits", label: "Habit check-in", description: "Today's habits, one tap to check in", module: "habits", minW: 1, maxW: 2, defaultW: 1, maxH: 2 },
  { type: "goals", label: "Goals", description: "Your active goals", module: "goals", minW: 1, maxW: 2, defaultW: 1, maxH: 2 },
  { type: "quick-capture", label: "Quick capture", description: "Add a task without leaving the dashboard", module: "tasks", minW: 1, maxW: 3, defaultW: 1 },
  { type: "deadlines", label: "Upcoming deadlines", description: "Overdue tasks and those due in the next two weeks", module: "tasks", minW: 1, maxW: 2, defaultW: 1, maxH: 2 },
  { type: "priorities", label: "Weekly priorities", description: "What matters most this week", module: "planner", minW: 1, maxW: 2, defaultW: 1, maxH: 2 },
  { type: "week-progress", label: "Weekly progress", description: "Tasks done vs. planned, by day", module: "planner", minW: 1, maxW: 3, defaultW: 2 },
  { type: "areas", label: "Progress by area", description: "Completion per category this week", module: "planner", minW: 1, maxW: 2, defaultW: 1 },
  { type: "reading", label: "Currently reading", description: "Books in progress", module: "planner", minW: 1, maxW: 1, defaultW: 1 },
  { type: "activity", label: "This week's activity", description: "Gym sessions and other activities", module: "planner", minW: 1, maxW: 2, defaultW: 1, maxH: 2 },
  { type: "reminder", label: "Reminder", description: "A personal note or a daily quote", module: "home", minW: 1, maxW: 3, defaultW: 1 },
] as const satisfies readonly WidgetDef[];

/**
 * Widget data families and the widget types that read them. A family is
 * loaded only when a visible widget in the active layout needs it, so turned-off
 * modules and widgets that aren't on the dashboard cost nothing.
 */
export const WIDGET_DATA_NEEDS = {
  weekTasks: ["today", "week-progress", "areas"],
  categories: ["today", "deadlines", "areas"],
  priorities: ["priorities"],
  upcoming: ["deadlines"],
  reading: ["reading"],
  activities: ["activity"],
  agenda: ["agenda"],
  habits: ["habits"],
  goals: ["goals"],
} as const satisfies Record<string, readonly string[]>;

/** Widget types that need server data (everything except quick capture and the reminder). */
export const DATA_WIDGET_TYPES: ReadonlySet<string> = new Set(Object.values(WIDGET_DATA_NEEDS).flat());

export type WidgetType = (typeof WIDGET_TYPES)[number]["type"];
const BY_TYPE = new Map<string, WidgetDef>(WIDGET_TYPES.map((w) => [w.type, w]));
export const getWidgetDef = (type: string): WidgetDef | undefined => BY_TYPE.get(type);
export const isWidgetType = (t: unknown): t is WidgetType => typeof t === "string" && BY_TYPE.has(t);

export type WidgetInstance = { id: string; type: string; w: 1 | 2 | 3; h?: 1 | 2 };
export type LayoutConfig = { version: 1 | 2; widgets: WidgetInstance[]; mobileOrder?: string[] };

const instanceId = z.string().regex(/^[a-z0-9]{6,24}$/, "Invalid widget id.");

/**
 * Server-side schema for a saved layout. Unknown widget *types* are allowed
 * (kept for forward compatibility) but must look like an id; widths are
 * clamped to the type's limits by `normaliseLayout`.
 */
export const layoutConfigSchema = z
  .object({
    version: z.union([z.literal(1), z.literal(2)]),
    widgets: z
      .array(
        z
          .object({
            id: instanceId,
            type: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/, "Invalid widget type."),
            w: z.union([z.literal(1), z.literal(2), z.literal(3)]),
            h: z.union([z.literal(1), z.literal(2)]).optional(),
          })
          .strict(),
      )
      .max(MAX_WIDGETS, `A layout can hold up to ${MAX_WIDGETS} widgets.`),
    mobileOrder: z.array(instanceId).max(MAX_WIDGETS).optional(),
  })
  .strict()
  .superRefine((c, ctx) => {
    const ids = new Set<string>();
    for (const w of c.widgets) {
      if (ids.has(w.id)) ctx.addIssue({ code: "custom", message: "Duplicate widget id." });
      ids.add(w.id);
    }
  });

/** Short random instance id (not security-sensitive; uniqueness within a layout). */
export function newInstanceId(): string {
  const bytes = new Uint8Array(8);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => (b % 36).toString(36)).join("") + Date.now().toString(36).slice(-4);
}

const clampH = (type: string, h: number | undefined): 1 | 2 => (h === 2 && (getWidgetDef(type)?.maxH ?? 1) === 2 ? 2 : 1);

/** v1 when no widget is taller than one row (readable by pre-2.0 builds), otherwise v2. */
export function finishLayout(widgets: WidgetInstance[], mobileOrder?: string[]): LayoutConfig {
  const tall = widgets.some((w) => w.h === 2);
  const out = widgets.map(({ h, ...rest }) => (tall && h === 2 ? { ...rest, h } : rest));
  return { version: tall ? 2 : 1, widgets: out, ...(mobileOrder ? { mobileOrder } : {}) };
}

const clampW = (type: string, w: number): 1 | 2 | 3 => {
  const d = getWidgetDef(type);
  if (!d) return Math.min(3, Math.max(1, Math.round(w))) as 1 | 2 | 3;
  return Math.min(d.maxW, Math.max(d.minW, Math.round(w))) as 1 | 2 | 3;
};

/**
 * Brings any stored value up to the current version: validates, clamps
 * widths, drops duplicate ids and keeps `mobileOrder` consistent with the
 * widget list. Invalid documents fall back to `fallback` (never throw).
 */
export function normaliseLayout(raw: unknown, fallback: () => LayoutConfig = defaultLayoutConfig): LayoutConfig {
  const parsed = layoutConfigSchema.safeParse(raw);
  if (!parsed.success) {
    // Version 0: the Phase 1 list of { id, visible } stored on user_settings.
    if (Array.isArray(raw)) return fromLegacy(raw as WidgetPref[]);
    return fallback();
  }
  const widgets = parsed.data.widgets.map((w) => ({ ...w, w: clampW(w.type, w.w), h: clampH(w.type, w.h) }));
  const ids = new Set(widgets.map((w) => w.id));
  let mobileOrder = parsed.data.mobileOrder?.filter((id) => ids.has(id));
  if (mobileOrder) {
    const seen = new Set(mobileOrder);
    mobileOrder = [...new Set(mobileOrder), ...widgets.map((w) => w.id).filter((id) => !seen.has(id))];
  }
  return finishLayout(widgets, mobileOrder);
}

/** Converts the Phase 1 Home layout (visible widgets, in order). */
export function fromLegacy(prefs: WidgetPref[]): LayoutConfig {
  const widgets: WidgetInstance[] = [];
  for (const p of prefs) {
    if (!p || typeof p !== "object" || !p.visible || !isWidgetType(p.id)) continue;
    if (widgets.some((w) => w.type === p.id)) continue;
    widgets.push({ id: newInstanceId(), type: p.id, w: getWidgetDef(p.id)!.defaultW });
  }
  return { version: 1, widgets: widgets.length ? widgets : defaultLayoutConfig().widgets };
}


export const DEFAULT_WIDGETS: WidgetType[] = ["today", "agenda", "habits", "goals", "quick-capture", "deadlines"];
/**
 * New accounts, "Default" in New layout and "Reset layout" use the Overview
 * preset (Design 2.0). Existing saved layouts are never changed by this.
 */
export const defaultLayoutConfig = () => presetLayout("overview");

/**
 * Layout presets (Refinement 1.3): starting arrangements for a NEW layout.
 * They arrange and size widgets only. They never switch modules on or off
 * (widgets of modules that are off are kept but hidden) and never touch
 * appearance. Applying one creates a new layout; saved layouts are never
 * overwritten. Only implemented widgets; all editable afterwards.
 *
 * Before 1.3 the presets were Focus, Productivity, Student and Creative.
 * Student and Creative now belong to workspace presets (src/lib/modules.ts).
 * Layouts already made from them are unaffected (a layout stores its widgets,
 * not the preset it came from); the old ids are accepted as aliases.
 */
type PresetWidget = WidgetType | { type: WidgetType; w?: 1 | 2 | 3; h?: 2 };
type PresetDef = { id: string; name: string; description: string; widgets: readonly PresetWidget[]; phoneOrder?: readonly WidgetType[] };
export const LAYOUT_PRESETS = [
  {
    // Design 2.0 Hybrid reference: a tall Today, a wide calendar, progress and
    // goals beside Today, then deadlines and capture. On phones: the two
    // summary tiles first, then Today and what's coming up.
    id: "overview",
    name: "Overview",
    description: "Today, calendar, weekly progress, goals, deadlines and capture",
    widgets: [
      { type: "today", h: 2 },
      { type: "agenda", w: 2 },
      { type: "week-progress", w: 1 },
      "goals",
      "deadlines",
      { type: "quick-capture", w: 2 },
    ],
    phoneOrder: ["week-progress", "agenda", "today", "deadlines", "goals", "quick-capture"],
  },
  {
    id: "minimal",
    name: "Minimal",
    description: "Today, agenda and quick capture",
    widgets: [{ type: "today", w: 2, h: 2 }, { type: "agenda", h: 2 }, { type: "quick-capture", w: 3 }],
  },
  {
    id: "balanced",
    name: "Balanced",
    description: "Today, agenda, habits, goals, priorities, deadlines and weekly progress",
    widgets: [{ type: "today", h: 2 }, "agenda", "habits", "goals", "priorities", "deadlines", { type: "week-progress", w: 2 }, "quick-capture"],
  },
  {
    id: "compact",
    name: "Compact",
    description: "Every widget at its smallest size, for an information-dense overview",
    widgets: [
      "today", "agenda", "deadlines", "habits", "goals", "priorities", "areas",
      { type: "week-progress", w: 2 }, "activity", "reading", "quick-capture", "reminder",
    ],
  },
] as const satisfies readonly PresetDef[];
export type LayoutPresetId = (typeof LAYOUT_PRESETS)[number]["id"];

/** Pre-1.3 layout preset ids → their closest current preset. */
export const LEGACY_LAYOUT_PRESETS: Record<string, LayoutPresetId> = {
  focus: "minimal",
  productivity: "balanced",
  student: "balanced",
  creative: "balanced",
};
export const LAYOUT_PRESET_IDS = [...LAYOUT_PRESETS.map((p) => p.id), ...Object.keys(LEGACY_LAYOUT_PRESETS)] as [string, ...string[]];

export function presetLayout(id: string): LayoutConfig {
  const key = (LEGACY_LAYOUT_PRESETS[id] ?? id) as LayoutPresetId;
  const preset: PresetDef = LAYOUT_PRESETS.find((p) => p.id === key) ?? LAYOUT_PRESETS.find((p) => p.id === "balanced")!;
  const widgets = preset.widgets.map((pw: PresetWidget): WidgetInstance => {
    const type = typeof pw === "string" ? pw : pw.type;
    const w = clampW(type, typeof pw === "string" || !pw.w ? getWidgetDef(type)!.defaultW : pw.w);
    const h = typeof pw === "string" ? 1 : clampH(type, pw.h);
    return h === 2 ? { id: newInstanceId(), type, w, h } : { id: newInstanceId(), type, w };
  });
  // Phone order by type (first instance of each), then anything not listed.
  const phone = preset.phoneOrder?.map((t) => widgets.find((w) => w.type === t)?.id).filter((id): id is string => !!id);
  const mobileOrder = phone ? [...phone, ...widgets.map((w) => w.id).filter((id) => !phone.includes(id))] : undefined;
  return finishLayout(widgets, mobileOrder);
}

export type WidgetVisibility = "visible" | "module-off" | "unsupported";

export function widgetVisibility(w: WidgetInstance, mods: ResolvedModule[]): WidgetVisibility {
  const def = getWidgetDef(w.type);
  if (!def) return "unsupported";
  return isModuleActive(mods, def.module) ? "visible" : "module-off";
}

/** Widgets to render, in order for the given breakpoint. */
export function orderedWidgets(cfg: LayoutConfig, mobile: boolean): WidgetInstance[] {
  if (!mobile || !cfg.mobileOrder) return cfg.widgets;
  const byId = new Map(cfg.widgets.map((w) => [w.id, w]));
  return cfg.mobileOrder.map((id) => byId.get(id)!).filter(Boolean);
}
