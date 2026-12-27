import { describe, expect, it } from "vitest";
import { defaultLayoutConfig, fromLegacy, isWidgetType, LAYOUT_PRESETS, layoutConfigSchema, MAX_WIDGETS, normaliseLayout, orderedWidgets, presetLayout, widgetVisibility } from "./dashboard";
import { resolveModules } from "./modules";

describe("dashboard layouts", () => {
  it("converts the Phase 1 Home layout, keeping only visible known widgets in order", () => {
    const cfg = fromLegacy([
      { id: "reminder", visible: true },
      { id: "today", visible: false },
      { id: "evil", visible: true },
      { id: "deadlines", visible: true },
    ]);
    expect(cfg.widgets.map((w) => w.type)).toEqual(["reminder", "deadlines"]);
  });

  it("migrates a legacy array stored where a layout is expected", () => {
    expect(normaliseLayout([{ id: "today", visible: true }]).widgets.map((w) => w.type)).toEqual(["today"]);
  });

  it("falls back to the default for invalid documents instead of throwing", () => {
    expect(normaliseLayout({ version: 99 }).widgets.length).toBe(defaultLayoutConfig().widgets.length);
    expect(normaliseLayout("<script>").widgets.length).toBeGreaterThan(0);
  });

  it("keeps unknown widget types (forward compatible) but clamps widths of known ones", () => {
    const cfg = normaliseLayout({ version: 1, widgets: [{ id: "aaaaaa1", type: "future-thing", w: 2 }, { id: "aaaaaa2", type: "reading", w: 3 }] });
    expect(cfg.widgets[0]).toEqual({ id: "aaaaaa1", type: "future-thing", w: 2 });
    expect(cfg.widgets[1].w).toBe(1); // reading is at most 1 column
  });

  it("rejects malformed layouts on save", () => {
    const ok = { version: 1, widgets: [{ id: "abcdef12", type: "today", w: 1 }] };
    expect(layoutConfigSchema.safeParse(ok).success).toBe(true);
    expect(layoutConfigSchema.safeParse({ ...ok, widgets: [{ id: "abcdef12", type: "today", w: 4 }] }).success).toBe(false);
    expect(layoutConfigSchema.safeParse({ ...ok, widgets: [{ id: "x", type: "today", w: 1 }] }).success).toBe(false);
    expect(layoutConfigSchema.safeParse({ ...ok, widgets: [{ id: "abcdef12", type: "../../etc", w: 1 }] }).success).toBe(false);
    expect(layoutConfigSchema.safeParse({ ...ok, widgets: [ok.widgets[0], ok.widgets[0]] }).success).toBe(false); // duplicate id
    expect(layoutConfigSchema.safeParse({ ...ok, css: "body{}" }).success).toBe(false);
    const many = Array.from({ length: MAX_WIDGETS + 1 }, (_, i) => ({ id: `abcdef${String(i).padStart(2, "0")}`, type: "today", w: 1 }));
    expect(layoutConfigSchema.safeParse({ version: 1, widgets: many }).success).toBe(false);
  });

  it("keeps a separate phone order without touching the desktop order", () => {
    const cfg = normaliseLayout({
      version: 1,
      widgets: [{ id: "aaaaaa1", type: "today", w: 1 }, { id: "aaaaaa2", type: "agenda", w: 1 }, { id: "aaaaaa3", type: "goals", w: 1 }],
      mobileOrder: ["aaaaaa3", "zzzzzz9", "aaaaaa1"],
    });
    expect(cfg.mobileOrder).toEqual(["aaaaaa3", "aaaaaa1", "aaaaaa2"]); // unknown dropped, missing appended
    expect(orderedWidgets(cfg, true).map((w) => w.id)).toEqual(["aaaaaa3", "aaaaaa1", "aaaaaa2"]);
    expect(orderedWidgets(cfg, false).map((w) => w.id)).toEqual(["aaaaaa1", "aaaaaa2", "aaaaaa3"]);
  });
});

describe("layout presets (Refinement 1.3)", () => {
  it("offers Overview (Design 2.0 default), Minimal, Balanced and Compact, each a valid layout of known widgets", () => {
    expect(LAYOUT_PRESETS.map((p) => p.name)).toEqual(["Overview", "Minimal", "Balanced", "Compact"]);
    for (const p of LAYOUT_PRESETS) {
      const cfg = presetLayout(p.id);
      expect(normaliseLayout(cfg)).toEqual(cfg);
      expect(cfg.widgets.every((w) => isWidgetType(w.type))).toBe(true);
      expect(new Set(cfg.widgets.map((w) => w.id)).size).toBe(cfg.widgets.length);
    }
  });

  it("keeps Compact denser than Balanced, and Minimal the smallest", () => {
    const n = (id: string) => presetLayout(id).widgets.length;
    expect(n("minimal")).toBeLessThan(n("balanced"));
    expect(n("balanced")).toBeLessThan(n("compact"));
    expect(presetLayout("compact").widgets.filter((w) => w.type !== "week-progress").every((w) => w.w === 1)).toBe(true);
  });

  it("maps the pre-1.3 preset ids instead of failing", () => {
    expect(presetLayout("focus").widgets.map((w) => w.type)).toEqual(presetLayout("minimal").widgets.map((w) => w.type));
    for (const old of ["productivity", "student", "creative"]) {
      expect(presetLayout(old).widgets.map((w) => w.type)).toEqual(presetLayout("balanced").widgets.map((w) => w.type));
    }
  });

  it("never changes modules: a widget of a module that is off stays in the layout, hidden", () => {
    const off = resolveModules([{ id: "habits", enabled: false }]);
    const habit = presetLayout("balanced").widgets.find((w) => w.type === "habits")!;
    expect(widgetVisibility(habit, off)).toBe("module-off");
  });
});

describe("layout v2 (row span) and adaptive sizes", () => {
  it("keeps v1 documents readable and writes v1 when nothing is tall", async () => {
    const { normaliseLayout } = await import("./dashboard");
    const v1 = { version: 1, widgets: [{ id: "abcdef12", type: "today", w: 1 }] };
    expect(normaliseLayout(v1)).toEqual(v1);
  });

  it("stores h: 2 only for widgets that support it, as v2", async () => {
    const { normaliseLayout } = await import("./dashboard");
    const cfg = normaliseLayout({
      version: 2,
      widgets: [
        { id: "abcdef12", type: "today", w: 1, h: 2 },
        { id: "abcdef13", type: "reading", w: 1, h: 2 },
      ],
    });
    expect(cfg.version).toBe(2);
    expect(cfg.widgets[0]).toEqual({ id: "abcdef12", type: "today", w: 1, h: 2 });
    expect(cfg.widgets[1]).toEqual({ id: "abcdef13", type: "reading", w: 1 });
  });

  it("rejects an invalid row span", async () => {
    const { layoutConfigSchema } = await import("./dashboard");
    expect(layoutConfigSchema.safeParse({ version: 2, widgets: [{ id: "abcdef12", type: "today", w: 1, h: 3 }] }).success).toBe(false);
  });

  it("maps footprints to small, medium and large", async () => {
    const { widgetSize } = await import("./dashboard");
    expect(widgetSize(1, 1)).toBe("small");
    expect(widgetSize(2, 1)).toBe("medium");
    expect(widgetSize(1, 2)).toBe("medium");
    expect(widgetSize(2, 2)).toBe("large");
    expect(widgetSize(3, 1)).toBe("large");
  });
});

describe("Design 2.0 layout presets", () => {
  it("give new Minimal and Balanced layouts a tall Today widget, saved as v2", async () => {
    const { presetLayout } = await import("./dashboard");
    for (const id of ["minimal", "balanced", "productivity"]) {
      const cfg = presetLayout(id);
      expect(cfg.version).toBe(2);
      expect(cfg.widgets.find((w) => w.type === "today")?.h).toBe(2);
    }
    const compact = presetLayout("compact");
    expect(compact.version).toBe(1);
    expect(compact.widgets.every((w) => !("h" in w))).toBe(true);
  });
});

describe("Overview preset (Design 2.0 Hybrid default)", () => {
  it("is the default for new layouts, with a phone order that leads with the summary tiles", () => {
    const cfg = defaultLayoutConfig();
    const types = cfg.widgets.map((w) => w.type);
    expect(types).toEqual(["today", "agenda", "week-progress", "goals", "deadlines", "quick-capture"]);
    expect(cfg.widgets[0].h).toBe(2);
    const byId = new Map(cfg.widgets.map((w) => [w.id, w.type]));
    expect(cfg.mobileOrder?.map((id) => byId.get(id))).toEqual(["week-progress", "agenda", "today", "deadlines", "goals", "quick-capture"]);
    expect(normaliseLayout(cfg)).toEqual(cfg);
  });
});
