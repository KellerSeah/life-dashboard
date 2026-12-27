/**
 * Appearance: theme mode, accent colour and density.
 *
 * The interface is monochrome; accents are the user's own. Every accent —
 * preset or custom — goes through `deriveAccent()`, which adjusts lightness
 * until the accent meets WCAG AA (4.5:1) as text on cards and on the page,
 * on its own soft tint, and under its foreground (button label) colour, in
 * both light and dark mode. Only validated "#rrggbb" values ever reach the
 * page, as CSS custom properties on <html>; nothing user-supplied is used as
 * raw CSS. tests (src/lib/appearance.test.ts) recompute the ratios.
 */

export const THEMES = ["dark", "light", "system"] as const;
export type ThemePref = (typeof THEMES)[number];

export const ACCENT_PRESETS = [
  { id: "neutral", label: "Neutral", base: "#8a8a8a" },
  { id: "ocean", label: "Ocean", base: "#3b82c4" },
  { id: "forest", label: "Forest", base: "#3f8f5e" },
  { id: "lavender", label: "Lavender", base: "#8b74d0" },
  { id: "sunset", label: "Sunset", base: "#d9783c" },
  { id: "rose", label: "Rose", base: "#d0587a" },
] as const;
export type AccentPresetId = (typeof ACCENT_PRESETS)[number]["id"];
export type AccentId = AccentPresetId | "custom";
export const ACCENT_IDS = ["neutral", "ocean", "forest", "lavender", "sunset", "rose", "custom"] as const satisfies readonly AccentId[];

export const DENSITIES = [
  { id: "compact", label: "Compact", description: "More on screen" },
  { id: "balanced", label: "Balanced", description: "The default" },
  { id: "comfortable", label: "Comfortable", description: "More breathing room" },
] as const;
export const DENSITY_IDS = ["compact", "balanced", "comfortable"] as const satisfies readonly Density[];
export type Density = (typeof DENSITIES)[number]["id"];

export type Appearance = {
  theme: ThemePref;
  accent: AccentId;
  /** "#rrggbb" when accent is "custom". */
  accentCustom: string | null;
  density: Density;
  reducedMotion: boolean;
};

export const DEFAULT_APPEARANCE: Appearance = {
  theme: "dark",
  accent: "neutral",
  accentCustom: null,
  density: "balanced",
  reducedMotion: false,
};

export const HEX_RE = /^#[0-9a-f]{6}$/;

// ─── Colour maths (WCAG 2.x relative luminance) ─────────────────────────────

type RGB = [number, number, number];
const toRgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;
const toHex = (c: RGB) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("")}`;
const channel = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
export const luminance = (hex: string) => {
  const [r, g, b] = toRgb(hex);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
};
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
const mix = (a: string, b: string, t: number) => {
  const [x, y] = [toRgb(a), toRgb(b)];
  return toHex(x.map((v, i) => v * (1 - t) + y[i] * t) as RGB);
};

/** Surfaces the accent must work on (keep in sync with globals.css). */
export const SURFACES = {
  light: { card: "#ffffff", page: "#f7f7f7", onAccent: "#ffffff" },
  dark: { card: "#1c1c1c", page: "#101010", onAccent: "#111111" },
} as const;

export type AccentVariant = { accent: string; soft: string; on: string };
export type DerivedAccent = { light: AccentVariant; dark: AccentVariant; adjusted: boolean };

const AA = 4.5;

function fit(base: string, mode: "light" | "dark"): AccentVariant {
  const s = SURFACES[mode];
  const toward = mode === "light" ? "#000000" : "#ffffff";
  const softOf = (c: string) => mix(c, s.card, mode === "light" ? 0.88 : 0.8);
  const ok = (c: string) =>
    contrast(c, s.card) >= AA && contrast(c, s.page) >= AA && contrast(s.onAccent, c) >= AA && contrast(c, softOf(c)) >= AA;
  let c = base;
  for (let i = 0; i < 60 && !ok(c); i++) c = mix(c, toward, 0.04);
  return { accent: c, soft: softOf(c), on: s.onAccent };
}

/** Accessible light/dark variants of any colour. `adjusted` = the colour had to change. */
export function deriveAccent(base: string): DerivedAccent {
  const hex = HEX_RE.test(base) ? base : "#8a8a8a";
  const light = fit(hex, "light");
  const dark = fit(hex, "dark");
  return { light, dark, adjusted: light.accent !== hex || dark.accent !== hex };
}

/** Neutral is the brand's monochrome: ink on light, paper on dark. */
const NEUTRAL: DerivedAccent = {
  light: { accent: "#111111", soft: "#ececec", on: "#ffffff" },
  dark: { accent: "#f5f5f5", soft: "#2e2e2e", on: "#111111" },
  adjusted: false,
};

export function resolveAccent(a: Pick<Appearance, "accent" | "accentCustom">): DerivedAccent {
  if (a.accent === "custom" && a.accentCustom && HEX_RE.test(a.accentCustom)) return deriveAccent(a.accentCustom);
  if (a.accent === "neutral" || a.accent === "custom") return NEUTRAL;
  const preset = ACCENT_PRESETS.find((p) => p.id === a.accent);
  return preset ? deriveAccent(preset.base) : NEUTRAL;
}

/**
 * Attributes for <html>: density/motion flags plus the accent as CSS custom
 * properties (`--accent-l`, `--accent-d`, …) that globals.css maps to the
 * active mode. Values are always computed hex colours.
 */
export function htmlAttributes(a: Appearance) {
  const acc = resolveAccent(a);
  const style = {
    "--accent-l": acc.light.accent,
    "--accent-soft-l": acc.light.soft,
    "--accent-on-l": acc.light.on,
    "--accent-d": acc.dark.accent,
    "--accent-soft-d": acc.dark.soft,
    "--accent-on-d": acc.dark.on,
  } as React.CSSProperties;
  return {
    "data-accent": a.accent,
    "data-density": a.density,
    ...(a.reducedMotion ? { "data-motion": "reduce" } : {}),
    style,
  };
}

/** Applies an accent to the live document (instant preview before the server confirms). */
export function applyAccentToDocument(a: Pick<Appearance, "accent" | "accentCustom">) {
  const acc = resolveAccent(a);
  const el = document.documentElement;
  el.dataset.accent = a.accent;
  el.style.setProperty("--accent-l", acc.light.accent);
  el.style.setProperty("--accent-soft-l", acc.light.soft);
  el.style.setProperty("--accent-on-l", acc.light.on);
  el.style.setProperty("--accent-d", acc.dark.accent);
  el.style.setProperty("--accent-soft-d", acc.dark.soft);
  el.style.setProperty("--accent-on-d", acc.dark.on);
}
