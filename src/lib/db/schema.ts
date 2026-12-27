import { sql, type SQL } from "drizzle-orm";
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgPolicy,
  pgTable,
  text,
  smallint,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { authenticatedRole, authUsers } from "drizzle-orm/supabase";

/**
 * Database schema.
 *
 * Security conventions (see SECURITY.md):
 * - Accounts live in Supabase Auth (`auth.users`); the app never stores passwords.
 * - Every table is owned by a user: `user_id` (or `id` for profiles) references
 *   `auth.users` with ON DELETE CASCADE.
 * - Every table has Row Level Security enabled with explicit SELECT / INSERT /
 *   UPDATE / DELETE policies for `authenticated`, keyed on the verified
 *   `auth.uid()`. UPDATE checks ownership of both the existing and the new row,
 *   so ownership can't be transferred.
 * - Grants (and the revocation of Supabase's default `anon` grants) live in the
 *   hand-written security migration in /drizzle.
 *
 * Calendar days are `date` ("YYYY-MM-DD"); moments are `timestamptz`. Weeks are
 * identified by their Monday and never rewritten, so history is preserved.
 */

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
};

/** `(select auth.uid())` is evaluated once per statement (Supabase guidance). */
const currentUser = sql`(select auth.uid())`;

/** RLS: the four standard owner-only policies for a table. */
function ownerPolicies(name: string, owner: AnyPgColumn) {
  const isOwner: SQL = sql`${currentUser} = ${owner}`;
  return [
    pgPolicy(`${name}_select_own`, { for: "select", to: authenticatedRole, using: isOwner }),
    pgPolicy(`${name}_insert_own`, { for: "insert", to: authenticatedRole, withCheck: isOwner }),
    pgPolicy(`${name}_update_own`, { for: "update", to: authenticatedRole, using: isOwner, withCheck: isOwner }),
    pgPolicy(`${name}_delete_own`, { for: "delete", to: authenticatedRole, using: isOwner }),
  ];
}

const ownerId = () =>
  uuid("user_id")
    .notNull()
    .references(() => authUsers.id, { onDelete: "cascade" });

// ─── Profile & settings ─────────────────────────────────────────────────────

export const profiles = pgTable(
  "profiles",
  {
    id: uuid("id")
      .primaryKey()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    ...timestamps,
  },
  (t) => ownerPolicies("profiles", t.id),
).enableRLS();

export type WidgetPref = { id: string; visible: boolean };
/** Stored module choice, in the user's sidebar order (see src/lib/modules.ts). */
export type StoredModulePref = { id: string; enabled: boolean; config?: Record<string, unknown> };

export const userSettings = pgTable(
  "user_settings",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    currency: text("currency").default("SGD").notNull(),
    timezone: text("timezone").default("UTC").notNull(),
    dashboardLayout: jsonb("dashboard_layout").$type<WidgetPref[]>(),
    reminder: text("reminder"),
    // Workspace customisation. Allowed values are enforced by CHECK constraints
    // in drizzle/0002_preferences.sql and by Zod in src/lib/schemas.ts.
    /** Ordered module choices; null = registry defaults. */
    modules: jsonb("modules").$type<StoredModulePref[]>(),
    /** New accounts start dark. */
    theme: text("theme").default("dark").notNull(),
    accent: text("accent").default("neutral").notNull(),
    /** "#rrggbb" when accent = "custom". Accessible variants are derived, never stored as CSS. */
    accentCustom: text("accent_custom"),
    /** Active dashboard layout. FK (active_layout_id, user_id) → dashboard_layouts in 0003. */
    activeLayoutId: uuid("active_layout_id"),
    /** compact | balanced | comfortable (Design 2.0, migration 0005; "comfortable" before 0005 meant today's balanced). */
    density: text("density").default("balanced").notNull(),
    /** Mobile bottom-bar destinations (module ids, 1–3, in order); null = defaults. Quick capture and More are fixed. */
    mobileNav: jsonb("mobile_nav").$type<string[]>(),
    reducedMotion: boolean("reduced_motion").default(false).notNull(),
    /** Module id of the page to open after sign-in. */
    landingPage: text("landing_page").default("home").notNull(),
    /** Starting preset chosen during onboarding (informational). */
    workspacePreset: text("workspace_preset"),
    /** Set when onboarding is finished or skipped. */
    onboardedAt: timestamp("onboarded_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => ownerPolicies("user_settings", t.userId),
).enableRLS();

// ─── Weekly planner ─────────────────────────────────────────────────────────

export const taskPriority = pgEnum("task_priority", ["low", "medium", "high"]);

export const taskCategories = pgTable(
  "task_categories",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: ownerId(),
    name: text("name").notNull(),
    color: text("color").notNull(),
    sortOrder: integer("sort_order").default(0).notNull(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("task_categories_user_name_uq").on(t.userId, t.name),
    // Target of the composite FK from tasks (same-owner integrity).
    unique("task_categories_id_user_uq").on(t.id, t.userId),
    ...ownerPolicies("task_categories", t.userId),
  ],
).enableRLS();

export const tasks = pgTable(
  "tasks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: ownerId(),
    title: text("title").notNull(),
    notes: text("notes"),
    /**
     * Monday of the week the task is planned in; null = not planned yet
     * (backlog). Always the Monday of `day` when `day` is set.
     */
    weekStart: date("week_start"),
    /** Planning date ("do it on"); null = anytime that week / unplanned. Distinct from the deadline. */
    day: date("day"),
    /** Due date ("must be done by"). */
    deadline: date("deadline"),
    /** Optional due time "HH:MM" on the deadline date, in the user's timezone. */
    dueTime: text("due_time"),
    priority: taskPriority("priority").default("medium").notNull(),
    /** FK (category_id, user_id) → task_categories(id, user_id) is in the security migration. */
    categoryId: uuid("category_id"),
    /**
     * Subtask of this task (one level only: a parent can't itself be a
     * subtask; enforced by a trigger). FK (parent_id, user_id) → tasks(id,
     * user_id) ON DELETE CASCADE is in 0004, so a parent is always the same owner's.
     */
    parentId: uuid("parent_id"),
    /** Goal this task contributes to. FK (goal_id, user_id) → goals ON DELETE SET NULL (goal_id), in 0004. */
    goalId: uuid("goal_id"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    sortOrder: integer("sort_order").default(0).notNull(),
    ...timestamps,
  },
  (t) => [
    unique("tasks_id_user_uq").on(t.id, t.userId),
    index("tasks_user_week_idx").on(t.userId, t.weekStart),
    index("tasks_user_deadline_idx").on(t.userId, t.deadline),
    index("tasks_user_day_idx").on(t.userId, t.day),
    index("tasks_parent_idx").on(t.parentId),
    index("tasks_user_goal_idx").on(t.userId, t.goalId),
    ...ownerPolicies("tasks", t.userId),
  ],
).enableRLS();

export const weeklyItemKind = pgEnum("weekly_item_kind", ["priority", "goal"]);

export const weeklyItems = pgTable(
  "weekly_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: ownerId(),
    weekStart: date("week_start").notNull(),
    kind: weeklyItemKind("kind").notNull(),
    /** The item's own words. Kept when it's linked, so a link never loses what was written. */
    title: text("title").notNull(),
    /** Own done flag, used when the item isn't linked to a task. */
    done: boolean("done").default(false).notNull(),
    /**
     * Optional references to the authoritative records (0004). A linked task's
     * completion is the item's state; nothing is copied. Same-owner FKs,
     * ON DELETE SET NULL, so deleting the task or goal keeps the item and its words.
     */
    taskId: uuid("task_id"),
    goalId: uuid("goal_id"),
    sortOrder: integer("sort_order").default(0).notNull(),
    ...timestamps,
  },
  (t) => [index("weekly_items_user_week_idx").on(t.userId, t.weekStart), ...ownerPolicies("weekly_items", t.userId)],
).enableRLS();

export const weeklyReflections = pgTable(
  "weekly_reflections",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: ownerId(),
    weekStart: date("week_start").notNull(),
    wentWell: text("went_well"),
    improve: text("improve"),
    learned: text("learned"),
    grateful: text("grateful"),
    nextFocus: text("next_focus"),
    /** 1–5 self-rating of the week. */
    rating: integer("rating"),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("weekly_reflections_user_week_uq").on(t.userId, t.weekStart),
    ...ownerPolicies("weekly_reflections", t.userId),
  ],
).enableRLS();

/** Gym sessions, runs, shoots… any activity worth counting. */
export const activities = pgTable(
  "activities",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: ownerId(),
    date: date("date").notNull(),
    type: text("type").notNull(),
    durationMin: integer("duration_min"),
    notes: text("notes"),
    ...timestamps,
  },
  (t) => [index("activities_user_date_idx").on(t.userId, t.date), ...ownerPolicies("activities", t.userId)],
).enableRLS();

// ─── Library (planner shows "currently reading"; full library is Phase 4) ──

export const bookStatus = pgEnum("book_status", ["want", "reading", "completed"]);

export const books = pgTable(
  "books",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: ownerId(),
    title: text("title").notNull(),
    author: text("author"),
    coverUrl: text("cover_url"),
    status: bookStatus("status").default("want").notNull(),
    currentPage: integer("current_page"),
    totalPages: integer("total_pages"),
    rating: integer("rating"),
    notes: text("notes"),
    startedAt: date("started_at"),
    finishedAt: date("finished_at"),
    ...timestamps,
  },
  (t) => [index("books_user_status_idx").on(t.userId, t.status), ...ownerPolicies("books", t.userId)],
).enableRLS();

// ─── Calendar ───────────────────────────────────────────────────────────────

/**
 * Native calendar events. Timed events store instants (`starts_at`/`ends_at`,
 * timestamptz); all-day events store calendar dates (`start_date`/`end_date`,
 * end inclusive) so they never shift with timezones. A CHECK constraint in
 * 0003 makes the two shapes mutually exclusive.
 */
export const calendarEvents = pgTable(
  "calendar_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: ownerId(),
    title: text("title").notNull(),
    description: text("description"),
    location: text("location"),
    allDay: boolean("all_day").default(false).notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    startDate: date("start_date"),
    endDate: date("end_date"),
    /** IANA zone the event was entered in (display hint; instants are absolute). */
    timezone: text("timezone").notNull(),
    ...timestamps,
  },
  (t) => [
    index("calendar_events_user_starts_idx").on(t.userId, t.startsAt),
    index("calendar_events_user_start_date_idx").on(t.userId, t.startDate),
    ...ownerPolicies("calendar_events", t.userId),
  ],
).enableRLS();

// ─── Habits ─────────────────────────────────────────────────────────────────

/** One schedule period: weekday bitmask (Mon = 1 … Sun = 64) in effect from `from`. */
export type HabitSchedulePeriod = { from: string; days: number };

export const habits = pgTable(
  "habits",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: ownerId(),
    name: text("name").notNull(),
    icon: text("icon").notNull(),
    color: text("color").notNull(),
    /** Current schedule: weekday bitmask, Mon = 1 … Sun = 64 (127 = every day). */
    schedule: smallint("schedule").notNull(),
    /**
     * Every schedule the habit has had, oldest first. History is evaluated
     * against the schedule in effect on each date, so changing the schedule
     * never rewrites past results.
     */
    scheduleHistory: jsonb("schedule_history").$type<HabitSchedulePeriod[]>().notNull(),
    notes: text("notes"),
    sortOrder: integer("sort_order").default(0).notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    unique("habits_id_user_uq").on(t.id, t.userId),
    index("habits_user_idx").on(t.userId, t.sortOrder),
    ...ownerPolicies("habits", t.userId),
  ],
).enableRLS();

export const habitCheckins = pgTable(
  "habit_checkins",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: ownerId(),
    /** FK (habit_id, user_id) → habits(id, user_id) ON DELETE CASCADE is in 0003. */
    habitId: uuid("habit_id").notNull(),
    /** Local calendar date of the check-in (user's timezone). */
    date: date("date").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("habit_checkins_habit_date_uq").on(t.habitId, t.date),
    index("habit_checkins_user_date_idx").on(t.userId, t.date),
    ...ownerPolicies("habit_checkins", t.userId),
  ],
).enableRLS();

// ─── Goals ──────────────────────────────────────────────────────────────────

export const goalCategory = pgEnum("goal_category", ["career", "education", "health", "personal", "creative", "finance", "other"]);
export const goalTimeframe = pgEnum("goal_timeframe", ["year", "quarter", "open"]);
/** completion = done / not done (progress set by hand); quantity = reach a number. */
export const goalKind = pgEnum("goal_kind", ["completion", "quantity"]);
export const goalStatus = pgEnum("goal_status", ["active", "completed", "archived"]);
/**
 * How a completion goal's progress is measured (1.3). manual = the number the
 * user sets; milestones = share of milestones done; tasks = share of linked
 * tasks done. Never switched automatically; quantity goals use their numbers.
 */
export const goalProgressMethod = pgEnum("goal_progress_method", ["manual", "milestones", "tasks"]);

export const goals = pgTable(
  "goals",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: ownerId(),
    title: text("title").notNull(),
    description: text("description"),
    category: goalCategory("category").default("personal").notNull(),
    timeframe: goalTimeframe("timeframe").default("open").notNull(),
    periodYear: integer("period_year"),
    periodQuarter: smallint("period_quarter"),
    kind: goalKind("kind").default("completion").notNull(),
    progressMethod: goalProgressMethod("progress_method").default("manual").notNull(),
    /** Manual progress 0–100 (completion goals). */
    progress: smallint("progress").default(0).notNull(),
    /** Quantity goals: current / target in `unit`. */
    currentValue: numeric("current_value", { precision: 14, scale: 2 }),
    targetValue: numeric("target_value", { precision: 14, scale: 2 }),
    unit: text("unit"),
    deadline: date("deadline"),
    status: goalStatus("status").default("active").notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    notes: text("notes"),
    sortOrder: integer("sort_order").default(0).notNull(),
    ...timestamps,
  },
  (t) => [
    unique("goals_id_user_uq").on(t.id, t.userId),
    index("goals_user_status_idx").on(t.userId, t.status),
    ...ownerPolicies("goals", t.userId),
  ],
).enableRLS();

export const goalMilestones = pgTable(
  "goal_milestones",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: ownerId(),
    /** FK (goal_id, user_id) → goals(id, user_id) ON DELETE CASCADE is in 0003. */
    goalId: uuid("goal_id").notNull(),
    title: text("title").notNull(),
    done: boolean("done").default(false).notNull(),
    sortOrder: integer("sort_order").default(0).notNull(),
    ...timestamps,
  },
  (t) => [
    index("goal_milestones_goal_idx").on(t.goalId),
    index("goal_milestones_user_idx").on(t.userId),
    ...ownerPolicies("goal_milestones", t.userId),
  ],
).enableRLS();

// ─── Dashboard layouts ──────────────────────────────────────────────────────

/** Validated by `layoutConfig` in src/lib/schemas.ts; see src/lib/dashboard.ts for versioning. */
export type StoredLayoutConfig = Record<string, unknown>;

export const dashboardLayouts = pgTable(
  "dashboard_layouts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: ownerId(),
    name: text("name").notNull(),
    config: jsonb("config").$type<StoredLayoutConfig>().notNull(),
    /** Optimistic concurrency: every save must name the revision it was based on. */
    revision: integer("revision").default(1).notNull(),
    sortOrder: integer("sort_order").default(0).notNull(),
    ...timestamps,
  },
  (t) => [
    unique("dashboard_layouts_id_user_uq").on(t.id, t.userId),
    index("dashboard_layouts_user_idx").on(t.userId, t.sortOrder),
    ...ownerPolicies("dashboard_layouts", t.userId),
  ],
).enableRLS();

// ─── Infrastructure ─────────────────────────────────────────────────────────

/**
 * Fixed-window rate-limit counters, shared by every server instance.
 * Keys are SHA-256 hashes (no raw emails or IPs). RLS is enabled with no
 * policies and no grants: only the SECURITY DEFINER function
 * `public.rate_limit_hit()` can touch it.
 */
export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  resetAt: timestamp("reset_at", { withTimezone: true }).notNull(),
}).enableRLS();

export type Profile = typeof profiles.$inferSelect;
export type UserSettings = typeof userSettings.$inferSelect;
export type TaskCategory = typeof taskCategories.$inferSelect;
export type WeeklyReflection = typeof weeklyReflections.$inferSelect;
export type Activity = typeof activities.$inferSelect;
export type Book = typeof books.$inferSelect;
export type CalendarEvent = typeof calendarEvents.$inferSelect;
export type Habit = typeof habits.$inferSelect;
export type HabitCheckin = typeof habitCheckins.$inferSelect;
export type Goal = typeof goals.$inferSelect;
export type GoalMilestone = typeof goalMilestones.$inferSelect;
export type DashboardLayout = typeof dashboardLayouts.$inferSelect;
export type Priority = (typeof taskPriority.enumValues)[number];

/** A task as lists load it: with its subtask progress (top-level tasks only). */
export type Task = typeof tasks.$inferSelect & { subtaskTotal?: number; subtaskDone?: number };
/** A weekly item with the live state of the task/goal it links to. */
export type WeeklyItem = typeof weeklyItems.$inferSelect & {
  linkedTaskTitle?: string | null;
  linkedTaskDone?: boolean | null;
  linkedGoalTitle?: string | null;
};
/** A goal with what its progress methods count. */
export type GoalWithCounts = Goal & { milestonesTotal?: number; milestonesDone?: number; tasksTotal?: number; tasksDone?: number };
