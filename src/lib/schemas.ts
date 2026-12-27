import { z } from "zod";
import { isValidTimeZone } from "@/lib/dates";
import { SUPPORTED_CURRENCIES } from "@/lib/utils";
import { email, isoDate, optionalIsoDate, optionalText, requiredText, uuid } from "@/lib/validation";
import { getModule, isModuleId, isPresetId, MODULES } from "@/lib/modules";
import { ACCENT_IDS, DENSITY_IDS, HEX_RE, THEMES } from "@/lib/appearance";
import { HABIT_COLORS, HABIT_ICONS } from "@/lib/habits";

/**
 * Every server-side input schema in one place (unit-tested in
 * tests/security/validation.test.ts). Length limits mirror the database CHECK
 * constraints in drizzle/0001_security.sql.
 */

// ─── Auth ───────────────────────────────────────────────────────────────────

/** Supabase hashes with bcrypt, which only uses the first 72 bytes. */
export const newPassword = z
  .string()
  .min(12, "Use at least 12 characters.")
  .refine((p) => new TextEncoder().encode(p).length <= 72, "Use at most 72 characters.")
  .refine((p) => new Set(p).size >= 5, "That password is too repetitive.");

export const signInSchema = z.object({
  email,
  password: z.string().min(1, "Enter your password.").max(200, "Incorrect email or password."),
  timezone: z.string().max(64).optional(),
});

export const resetRequestSchema = z.object({ email });

export const totpCode = z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code from your authenticator app.");

export const setPasswordSchema = z
  .object({ password: newPassword, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { message: "Passwords do not match.", path: ["confirm"] });

export const changePasswordSchema = z
  .object({ current: z.string().min(1, "Enter your current password.").max(200), next: newPassword, confirm: z.string() })
  .refine((v) => v.next === v.confirm, { message: "New passwords do not match." })
  .refine((v) => v.next !== v.current, { message: "Choose a password different from your current one." });

// ─── Planner ────────────────────────────────────────────────────────────────

export const priority = z.enum(["low", "medium", "high"]);

export const timeOfDay = z
  .union([z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a time like 09:30."), z.literal(""), z.null()])
  .optional()
  .transform((v) => v || null);

export const taskInput = z.object({
  title: requiredText("Title", 200),
  notes: optionalText(4000),
  /** Week the task is planned in; omitted/null = unplanned (backlog). A planned day always wins. */
  weekStart: optionalIsoDate,
  day: optionalIsoDate,
  deadline: optionalIsoDate,
  dueTime: timeOfDay,
  priority: priority.default("medium"),
  categoryId: z.union([uuid, z.literal(""), z.null()]).optional().transform((v) => v || null),
  /** Goal this task contributes to. Omitted = leave as is; ""/null = unlink. */
  goalId: z.union([uuid, z.literal(""), z.null()]).optional().transform((v) => (v === undefined ? undefined : v || null)),
}).refine((t) => !t.dueTime || t.deadline, { message: "Add a due date before a due time.", path: ["dueTime"] });
export type TaskInput = z.input<typeof taskInput>;

export const weeklyItemCreate = z.object({
  weekStart: isoDate,
  kind: z.enum(["priority", "goal"]),
  title: requiredText("Title", 200),
});
export const weeklyItemPatch = z.object({ title: requiredText("Title", 200).optional(), done: z.boolean().optional() });
/** Link a weekly priority or goal to an existing task and/or goal (null = unlink). */
export const weeklyItemLink = z
  .object({ taskId: uuid.nullable().optional(), goalId: uuid.nullable().optional() })
  .strict()
  .refine((l) => l.taskId !== undefined || l.goalId !== undefined, "Nothing to link.");
export const subtaskTitle = requiredText("Subtask", 200);

export const reflectionInput = z.object({
  weekStart: isoDate,
  wentWell: optionalText(5000),
  improve: optionalText(5000),
  learned: optionalText(5000),
  grateful: optionalText(5000),
  nextFocus: optionalText(5000),
  rating: z.number().int().min(1).max(5).nullable().optional(),
});

export const activityInput = z.object({
  date: isoDate,
  type: requiredText("Activity", 60),
  durationMin: z
    .number()
    .int("Duration must be whole minutes.")
    .min(1, "Duration must be at least 1 minute.")
    .max(1440, "Duration can't exceed a day.")
    .nullable()
    .optional(),
  notes: optionalText(1000),
});

const pages = z.number().int().min(0).max(100_000).nullable().optional();

export const bookInput = z
  .object({
    title: requiredText("Title", 300),
    author: optionalText(200),
    currentPage: pages,
    totalPages: pages,
    status: z.enum(["want", "reading", "completed"]).default("reading"),
    today: isoDate,
  })
  .refine((b) => b.currentPage == null || b.totalPages == null || b.currentPage <= b.totalPages, {
    message: "Current page can't be past the last page.",
  });

// ─── Settings ───────────────────────────────────────────────────────────────

export const profileInput = z.object({ name: requiredText("Name", 80) });

export const preferencesInput = z.object({
  currency: z.enum(SUPPORTED_CURRENCIES, "Please choose a supported currency."),
  timezone: z.string().max(64).refine(isValidTimeZone, "Please choose a valid timezone."),
});

export const reminderInput = optionalText(500);

export const categoryInput = z.object({
  name: requiredText("Name", 40),
  color: z.string().regex(/^#[0-9a-f]{6}$/i, "Please pick a colour."),
});

// ─── Workspace customisation ────────────────────────────────────────────────

export const hexColour = z
  .string()
  .trim()
  .toLowerCase()
  .regex(HEX_RE, "Enter a colour like #3b82c4.");

export const appearanceInput = z
  .object({
    theme: z.enum(THEMES, "Please choose a theme."),
    accent: z.enum(ACCENT_IDS, "Please choose an accent colour."),
    accentCustom: hexColour.nullable(),
    density: z.enum(DENSITY_IDS, "Please choose a density."),
    reducedMotion: z.boolean(),
  })
  .partial()
  .strict()
  .refine((a) => a.accent !== "custom" || !!a.accentCustom, { message: "Choose a custom colour.", path: ["accentCustom"] });

/** Mobile bottom-bar destinations: 1–3 distinct registered module ids (availability is checked in the action). */
export const mobileNavInput = z
  .array(z.string().max(40).refine(isModuleId, "Unknown module."))
  .min(1, "Choose at least one destination.")
  .max(3, "Choose up to three destinations.")
  .refine((ids) => new Set(ids).size === ids.length, "Each destination can only appear once.");

/**
 * Module choices in sidebar order. Every id must be a registered module, at
 * most once; foundational modules must stay on; config must match that
 * module's own schema (unknown keys are rejected).
 */
export const modulesInput = z
  .array(
    z
      .object({
        id: z.string().max(40).refine(isModuleId, "Unknown module."),
        enabled: z.boolean(),
        config: z.record(z.string().max(40), z.unknown()).optional(),
      })
      .strict(),
  )
  .max(MODULES.length)
  .superRefine((mods, ctx) => {
    const seen = new Set<string>();
    for (const [i, m] of mods.entries()) {
      if (!isModuleId(m.id)) continue;
      if (seen.has(m.id)) ctx.addIssue({ code: "custom", message: "Each module can only appear once.", path: [i, "id"] });
      seen.add(m.id);
      const def = getModule(m.id);
      if (def.foundational && !m.enabled) ctx.addIssue({ code: "custom", message: `${def.name} can't be turned off.`, path: [i, "enabled"] });
      if (m.config !== undefined) {
        const schema = def.configSchema?.strict();
        if (!schema || !schema.safeParse(m.config).success) {
          ctx.addIssue({ code: "custom", message: `Invalid settings for ${def.name}.`, path: [i, "config"] });
        }
      }
    }
  });

export const landingPageInput = z.string().max(40).refine(isModuleId, "Please choose a page.");

export const onboardingInput = z
  .object({
    preset: z.string().max(40).refine(isPresetId, "Please choose a starting point.").nullable(),
    modules: modulesInput,
    appearance: appearanceInput,
    landingPage: landingPageInput,
  })
  .strict();

// ─── Calendar ───────────────────────────────────────────────────────────────

/**
 * Events are entered as local wall-clock values; the server converts timed
 * events to instants in the user's own timezone (from their settings, never
 * from the client). All-day events keep plain dates (end inclusive).
 */
export const eventInput = z
  .object({
    title: requiredText("Title", 200),
    description: optionalText(4000),
    location: optionalText(300),
    allDay: z.boolean(),
    startDate: isoDate,
    endDate: isoDate,
    startTime: timeOfDay,
    endTime: timeOfDay,
  })
  .strict()
  .superRefine((e, ctx) => {
    if (e.endDate < e.startDate) ctx.addIssue({ code: "custom", message: "The event can't end before it starts.", path: ["endDate"] });
    if (e.allDay) return;
    if (!e.startTime || !e.endTime) {
      ctx.addIssue({ code: "custom", message: "Add a start and end time, or make it all-day.", path: ["startTime"] });
    } else if (e.endDate === e.startDate && e.endTime <= e.startTime) {
      ctx.addIssue({ code: "custom", message: "The end time must be after the start time.", path: ["endTime"] });
    }
  });

export const dateRangeInput = z
  .object({ from: isoDate, to: isoDate })
  .refine((r) => r.from <= r.to && (Date.parse(r.to) - Date.parse(r.from)) / 86_400_000 <= 62, "That date range is too long.");

// ─── Habits ─────────────────────────────────────────────────────────────────

export const habitInput = z
  .object({
    name: requiredText("Name", 80),
    icon: z.enum(HABIT_ICONS, "Please choose an icon."),
    color: z.enum(HABIT_COLORS, "Please choose a colour."),
    schedule: z.number().int().min(1, "Choose at least one day.").max(127),
    notes: optionalText(1000),
  })
  .strict();

export const checkinInput = z.object({ habitId: uuid, date: isoDate, done: z.boolean() }).strict();

// ─── Goals ──────────────────────────────────────────────────────────────────

const money = z.number().finite().min(0, "Use a positive number.").max(999_999_999_999, "That number is too large.");

export const goalInput = z
  .object({
    title: requiredText("Title", 200),
    description: optionalText(4000),
    category: z.enum(["career", "education", "health", "personal", "creative", "finance", "other"]),
    timeframe: z.enum(["year", "quarter", "open"]),
    periodYear: z.number().int().min(2000).max(2200).nullable().optional(),
    periodQuarter: z.number().int().min(1).max(4).nullable().optional(),
    kind: z.enum(["completion", "quantity"]),
    /** How a completion goal's progress is measured; ignored for quantity goals. */
    progressMethod: z.enum(["manual", "milestones", "tasks"]).default("manual"),
    targetValue: money.nullable().optional(),
    currentValue: money.nullable().optional(),
    unit: optionalText(20),
    deadline: optionalIsoDate,
    notes: optionalText(4000),
  })
  .strict()
  .superRefine((g, ctx) => {
    if (g.timeframe !== "open" && !g.periodYear) ctx.addIssue({ code: "custom", message: "Choose a year.", path: ["periodYear"] });
    if (g.timeframe === "quarter" && !g.periodQuarter) ctx.addIssue({ code: "custom", message: "Choose a quarter.", path: ["periodQuarter"] });
    if (g.kind === "quantity" && !(g.targetValue && g.targetValue > 0)) {
      ctx.addIssue({ code: "custom", message: "Set a target above zero.", path: ["targetValue"] });
    }
  });

export const goalProgressInput = z
  .object({
    progress: z.number().int().min(0).max(100).optional(),
    currentValue: money.optional(),
  })
  .strict()
  .refine((p) => p.progress !== undefined || p.currentValue !== undefined, "Nothing to update.");

export const goalStatusInput = z.enum(["active", "completed", "archived"]);
export const milestoneTitle = requiredText("Milestone", 200);

// ─── Dashboard layouts ──────────────────────────────────────────────────────

export const layoutName = requiredText("Name", 60);

export { uuid };
