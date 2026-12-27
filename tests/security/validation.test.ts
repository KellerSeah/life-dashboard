import { describe, expect, it } from "vitest";
import {
  activityInput,
  bookInput,
  categoryInput,
  changePasswordSchema,
  newPassword,
  preferencesInput,
  reflectionInput,
  signInSchema,
  taskInput,
  totpCode,
  uuid,
  appearanceInput,
  checkinInput,
  eventInput,
  goalInput,
  goalProgressInput,
  habitInput,
  landingPageInput,
  modulesInput,
  onboardingInput,
} from "@/lib/schemas";

const task = { title: "Edit the short film", weekStart: "2026-11-23" };

describe("server-side input validation", () => {
  it("accepts a well-formed task and normalises optional fields", () => {
    const t = taskInput.parse({ ...task, notes: "  ", categoryId: "" });
    expect(t).toMatchObject({ title: "Edit the short film", notes: null, categoryId: null, priority: "medium" });
  });

  it("rejects missing, blank and oversized text", () => {
    expect(taskInput.safeParse({ ...task, title: "" }).success).toBe(false);
    expect(taskInput.safeParse({ ...task, title: "   " }).success).toBe(false);
    expect(taskInput.safeParse({ ...task, title: "x".repeat(201) }).success).toBe(false);
    expect(taskInput.safeParse({ ...task, notes: "x".repeat(4001) }).success).toBe(false);
    expect(reflectionInput.safeParse({ weekStart: "2026-11-23", wentWell: "x".repeat(5001) }).success).toBe(false);
  });

  it("rejects invalid dates, enums, ids and numbers", () => {
    expect(taskInput.safeParse({ ...task, weekStart: "2026-02-30" }).success).toBe(false);
    expect(taskInput.safeParse({ ...task, deadline: "tomorrow" }).success).toBe(false);
    expect(taskInput.safeParse({ ...task, priority: "urgent" }).success).toBe(false);
    expect(taskInput.safeParse({ ...task, categoryId: "1 OR 1=1" }).success).toBe(false);
    expect(uuid.safeParse("../../etc/passwd").success).toBe(false);
    expect(activityInput.safeParse({ date: "2026-11-23", type: "Gym", durationMin: -5 }).success).toBe(false);
    expect(activityInput.safeParse({ date: "2026-11-23", type: "Gym", durationMin: 1.5 }).success).toBe(false);
    expect(reflectionInput.safeParse({ weekStart: "2026-11-23", rating: 6 }).success).toBe(false);
    expect(bookInput.safeParse({ title: "B", currentPage: 300, totalPages: 200, today: "2026-11-29" }).success).toBe(false);
  });

  it("rejects type confusion (objects/arrays where strings are expected)", () => {
    expect(taskInput.safeParse({ ...task, title: { $ne: null } }).success).toBe(false);
    expect(taskInput.safeParse({ ...task, title: ["a"] }).success).toBe(false);
    expect(categoryInput.safeParse({ name: "x", color: "red;background:url(x)" }).success).toBe(false);
  });

  it("keeps SQL / HTML payloads as inert text (they are parameterised and escaped downstream)", () => {
    const sqlPayload = `'); DROP TABLE tasks; --`;
    const xss = `<img src=x onerror=alert(1)>`;
    expect(taskInput.parse({ ...task, title: sqlPayload }).title).toBe(sqlPayload);
    expect(taskInput.parse({ ...task, title: xss }).title).toBe(xss);
  });

  it("validates preferences against allow-lists", () => {
    expect(preferencesInput.safeParse({ currency: "SGD", timezone: "Asia/Singapore" }).success).toBe(true);
    expect(preferencesInput.safeParse({ currency: "XXX", timezone: "Asia/Singapore" }).success).toBe(false);
    expect(preferencesInput.safeParse({ currency: "SGD", timezone: "Mars/Olympus" }).success).toBe(false);
  });

  it("validates workspace customisation against the module registry", () => {
    expect(modulesInput.safeParse([{ id: "planner", enabled: false }, { id: "home", enabled: true }]).success).toBe(true);
    // Unknown modules, duplicates, prototype keys and oversized lists.
    expect(modulesInput.safeParse([{ id: "evil", enabled: true }]).success).toBe(false);
    expect(modulesInput.safeParse([{ id: "__proto__", enabled: true }]).success).toBe(false);
    expect(modulesInput.safeParse([{ id: "planner", enabled: true }, { id: "planner", enabled: false }]).success).toBe(false);
    expect(modulesInput.safeParse(Array.from({ length: 100 }, () => ({ id: "planner", enabled: true }))).success).toBe(false);
    // Foundational modules can't be switched off.
    expect(modulesInput.safeParse([{ id: "settings", enabled: false }]).success).toBe(false);
    expect(modulesInput.safeParse([{ id: "home", enabled: false }]).success).toBe(false);
    // Module config must match that module's schema exactly.
    expect(modulesInput.safeParse([{ id: "planner", enabled: true, config: { defaultView: "day" } }]).success).toBe(true);
    expect(modulesInput.safeParse([{ id: "planner", enabled: true, config: { defaultView: "<script>" } }]).success).toBe(false);
    expect(modulesInput.safeParse([{ id: "planner", enabled: true, config: { defaultView: "day", extra: 1 } }]).success).toBe(false);
    expect(modulesInput.safeParse([{ id: "home", enabled: true, config: { anything: true } }]).success).toBe(false);
    // No extra properties (e.g. a forged user_id) slip through.
    expect(modulesInput.safeParse([{ id: "planner", enabled: true, userId: "x" }]).success).toBe(false);
  });

  it("validates appearance, start page and onboarding input", () => {
    expect(appearanceInput.safeParse({ theme: "dark", accent: "ocean", density: "compact", reducedMotion: true }).success).toBe(true);
    expect(appearanceInput.safeParse({ accent: "custom", accentCustom: "#3B82C4" }).data).toEqual({ accent: "custom", accentCustom: "#3b82c4" });
    expect(appearanceInput.safeParse({ accent: "custom" }).success).toBe(false); // custom needs a colour
    expect(appearanceInput.safeParse({ accent: "custom", accentCustom: "red" }).success).toBe(false);
    expect(appearanceInput.safeParse({ accentCustom: "#fff; background:url(x)" }).success).toBe(false);
    expect(appearanceInput.safeParse({ accent: "moss" }).success).toBe(false); // retired Phase 1 id
    expect(appearanceInput.safeParse({ accent: "#ff0000" }).success).toBe(false);
    expect(appearanceInput.safeParse({ theme: "neon" }).success).toBe(false);
    expect(appearanceInput.safeParse({ density: "huge" }).success).toBe(false);
    for (const density of ["compact", "balanced", "comfortable"]) expect(appearanceInput.safeParse({ density }).success).toBe(true);
  });

  it("validates mobile bottom-bar destinations", async () => {
    const { mobileNavInput } = await import("@/lib/schemas");
    expect(mobileNavInput.safeParse(["home", "my-day", "calendar"]).success).toBe(true);
    expect(mobileNavInput.safeParse([]).success).toBe(false);
    expect(mobileNavInput.safeParse(["home", "my-day", "calendar", "tasks"]).success).toBe(false);
    expect(mobileNavInput.safeParse(["home", "home"]).success).toBe(false);
    expect(mobileNavInput.safeParse(["https://evil.example"]).success).toBe(false);
    expect(appearanceInput.safeParse({ reducedMotion: "yes" }).success).toBe(false);
    expect(appearanceInput.safeParse({ theme: "dark", onboardedAt: null }).success).toBe(false);
    expect(landingPageInput.safeParse("planner").success).toBe(true);
    expect(landingPageInput.safeParse("https://evil.example").success).toBe(false);
    const ok = { preset: "student", modules: [{ id: "planner", enabled: true }], appearance: { accent: "neutral" }, landingPage: "home" };
    expect(onboardingInput.safeParse(ok).success).toBe(true);
    expect(onboardingInput.safeParse({ ...ok, preset: null }).success).toBe(true);
    expect(onboardingInput.safeParse({ ...ok, preset: "hacker" }).success).toBe(false);
    expect(onboardingInput.safeParse({ ...ok, onboardedAt: "2020-01-01" }).success).toBe(false);
  });

  it("validates calendar events (shape, order, times)", () => {
    const base = { title: "Shoot", allDay: false, startDate: "2026-12-01", endDate: "2026-12-01", startTime: "09:00", endTime: "11:00" };
    expect(eventInput.safeParse(base).success).toBe(true);
    expect(eventInput.safeParse({ ...base, endTime: "08:00" }).success).toBe(false);
    expect(eventInput.safeParse({ ...base, endDate: "2026-11-30" }).success).toBe(false);
    expect(eventInput.safeParse({ ...base, startTime: null }).success).toBe(false);
    expect(eventInput.safeParse({ ...base, startTime: "25:00" }).success).toBe(false);
    expect(eventInput.safeParse({ ...base, endDate: "2026-12-02", endTime: "01:00" }).success).toBe(true); // overnight
    expect(eventInput.safeParse({ ...base, allDay: true, startTime: null, endTime: null }).success).toBe(true);
    expect(eventInput.safeParse({ ...base, userId: "x" }).success).toBe(false);
    expect(eventInput.safeParse({ ...base, title: "x".repeat(201) }).success).toBe(false);
  });

  it("validates habits and check-ins", () => {
    const h = { name: "Read", icon: "book-open", color: "ocean", schedule: 31, notes: null };
    expect(habitInput.safeParse(h).success).toBe(true);
    expect(habitInput.safeParse({ ...h, schedule: 0 }).success).toBe(false);
    expect(habitInput.safeParse({ ...h, schedule: 128 }).success).toBe(false);
    expect(habitInput.safeParse({ ...h, icon: "<svg onload=x>" }).success).toBe(false);
    expect(habitInput.safeParse({ ...h, color: "#ff0000" }).success).toBe(false);
    expect(checkinInput.safeParse({ habitId: "not-a-uuid", date: "2026-11-29", done: true }).success).toBe(false);
    expect(checkinInput.safeParse({ habitId: "6f1b1b7e-8c1e-4d2a-9a3b-2f0c9d1e2a3b", date: "2026-02-30", done: true }).success).toBe(false);
  });

  it("validates goals and progress", () => {
    const g = { title: "Portfolio", category: "creative", timeframe: "year", periodYear: 2027, kind: "completion" };
    expect(goalInput.safeParse(g).success).toBe(true);
    expect(goalInput.safeParse({ ...g, periodYear: null }).success).toBe(false);
    expect(goalInput.safeParse({ ...g, timeframe: "quarter" }).success).toBe(false); // needs a quarter
    expect(goalInput.safeParse({ ...g, kind: "quantity" }).success).toBe(false); // needs a target
    expect(goalInput.safeParse({ ...g, kind: "quantity", targetValue: 12, unit: "films" }).success).toBe(true);
    expect(goalInput.safeParse({ ...g, kind: "quantity", targetValue: -1 }).success).toBe(false);
    expect(goalInput.safeParse({ ...g, category: "hacking" }).success).toBe(false);
    expect(goalProgressInput.safeParse({ progress: 101 }).success).toBe(false);
    expect(goalProgressInput.safeParse({ progress: 50.5 }).success).toBe(false);
    expect(goalProgressInput.safeParse({ currentValue: Number.POSITIVE_INFINITY }).success).toBe(false);
    expect(goalProgressInput.safeParse({}).success).toBe(false);
  });

  it("only allows a due time together with a due date", () => {
    const t = { title: "Edit reel", deadline: "2026-12-01", dueTime: "17:30" };
    expect(taskInput.safeParse(t).success).toBe(true);
    expect(taskInput.safeParse({ ...t, deadline: null }).success).toBe(false);
    expect(taskInput.safeParse({ ...t, dueTime: "5pm" }).success).toBe(false);
    expect(taskInput.safeParse({ title: "Backlog idea" }).data?.weekStart).toBeNull();
  });

  it("enforces the password policy", () => {
    expect(newPassword.safeParse("short").success).toBe(false);
    expect(newPassword.safeParse("aaaaaaaaaaaaaaaa").success).toBe(false); // too repetitive
    expect(newPassword.safeParse("x".repeat(73)).success).toBe(false); // bcrypt 72-byte limit
    expect(newPassword.safeParse("correct horse battery staple").success).toBe(true);
    expect(changePasswordSchema.safeParse({ current: "same password 123", next: "same password 123", confirm: "same password 123" }).success).toBe(false);
  });

  it("validates sign-in and MFA inputs", () => {
    expect(signInSchema.safeParse({ email: "not-an-email", password: "x" }).success).toBe(false);
    expect(signInSchema.parse({ email: "  Owner@Example.com ", password: "x" }).email).toBe("owner@example.com");
    expect(totpCode.safeParse("12345").success).toBe(false);
    expect(totpCode.safeParse("12a456").success).toBe(false);
    expect(totpCode.safeParse("123456").success).toBe(true);
  });
});
