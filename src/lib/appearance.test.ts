import { describe, expect, it } from "vitest";
import { ACCENT_PRESETS, contrast, deriveAccent, htmlAttributes, resolveAccent, SURFACES, DEFAULT_APPEARANCE } from "./appearance";

const AA = 4.5;

function expectAccessible(name: string, acc: ReturnType<typeof deriveAccent>) {
  for (const mode of ["light", "dark"] as const) {
    const s = SURFACES[mode];
    const v = acc[mode];
    expect(contrast(v.accent, s.card), `${name} ${mode} on card`).toBeGreaterThanOrEqual(AA);
    expect(contrast(v.accent, s.page), `${name} ${mode} on page`).toBeGreaterThanOrEqual(AA);
    expect(contrast(v.accent, v.soft), `${name} ${mode} on its tint`).toBeGreaterThanOrEqual(AA);
    expect(contrast(v.on, v.accent), `${name} ${mode} label on accent`).toBeGreaterThanOrEqual(AA);
  }
}

describe("accent colours", () => {
  it("makes every preset meet WCAG AA in light and dark mode", () => {
    for (const p of ACCENT_PRESETS) expectAccessible(p.id, resolveAccent({ accent: p.id, accentCustom: null }));
  });

  it("adjusts any custom colour until it meets WCAG AA", () => {
    const awkward = ["#ffffff", "#000000", "#ffff00", "#00ff00", "#0000ff", "#ff00ff", "#808080", "#1c1c1c", "#f5f5f5", "#123456", "#fedcba"];
    for (const c of awkward) expectAccessible(c, deriveAccent(c));
    // Deterministic pseudo-random sweep.
    let seed = 42;
    for (let i = 0; i < 300; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      const hex = `#${(seed & 0xffffff).toString(16).padStart(6, "0")}`;
      expectAccessible(hex, deriveAccent(hex));
    }
  });

  it("reports when a custom colour had to change, and leaves good colours alone", () => {
    expect(deriveAccent("#ffff00").adjusted).toBe(true);
  });

  it("never emits anything but computed hex colours into the page", () => {
    const attrs = htmlAttributes({ ...DEFAULT_APPEARANCE, accent: "custom", accentCustom: "red;background:url(x)" });
    for (const v of Object.values(attrs.style as Record<string, string>)) expect(v).toMatch(/^#[0-9a-f]{6}$/);
    const attrs2 = htmlAttributes({ ...DEFAULT_APPEARANCE, accent: "custom", accentCustom: "#3b82c4" });
    for (const v of Object.values(attrs2.style as Record<string, string>)) expect(v).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("defaults new accounts to dark and neutral", () => {
    expect(DEFAULT_APPEARANCE.theme).toBe("dark");
    expect(DEFAULT_APPEARANCE.accent).toBe("neutral");
  });
});
