import "server-only";
import { and, asc, between, desc, eq, getTableColumns, gt, gte, isNotNull, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import { withUser, type Tx } from "@/lib/db";
import {
  type Activity,
  type Book,
  type CalendarEvent,
  type Goal,
  type Task,
  type TaskCategory,
  type WeeklyItem,
  activities,
  books,
  calendarEvents,
  dashboardLayouts,
  goalMilestones,
  goals,
  habitCheckins,
  habits,
  taskCategories,
  tasks,
  userSettings,
  weeklyItems,
  weeklyReflections,
} from "@/lib/db/schema";
import { addDays, startOfWeek, type ISODate } from "@/lib/dates";
import { DATA_WIDGET_TYPES, defaultLayoutConfig, fromLegacy, MAX_LAYOUTS, normaliseLayout, WIDGET_DATA_NEEDS } from "@/lib/dashboard";
import { localDayRange } from "@/lib/time";

// All reads run under RLS via withUser(), plus an explicit owner filter.
//
// Independent reads inside one transaction are started together with
// Promise.all: postgres.js pipelines them on the transaction's connection, so
// they cost about one network round trip instead of one each. Each page loads
// in a single transaction.

const categoriesOf = (tx: Tx, userId: string) =>
  tx
    .select()
    .from(taskCategories)
    .where(eq(taskCategories.userId, userId))
    .orderBy(asc(taskCategories.sortOrder), asc(taskCategories.createdAt));

const readingOf = (tx: Tx, userId: string) =>
  tx
    .select()
    .from(books)
    .where(and(eq(books.userId, userId), eq(books.status, "reading")))
    .orderBy(desc(books.updatedAt));

/**
 * Task rows for lists, with their subtask progress counted in the same query
 * (correlated subqueries on tasks_parent_idx, so no extra round trip).
 * The outer table is named explicitly ("tasks"."id"): Drizzle renders a
 * column unqualified in a single-table select, which inside the subquery
 * would refer to the subquery's own row and always count 0.
 * Lists show top-level tasks only: subtasks live inside their parent.
 */
export const taskListCols = {
  ...getTableColumns(tasks),
  subtaskTotal: sql<number>`(select count(*) from public.tasks s where s.parent_id = "tasks"."id")`.mapWith(Number),
  subtaskDone: sql<number>`(select count(*) from public.tasks s where s.parent_id = "tasks"."id" and s.completed_at is not null)`.mapWith(Number),
};
const topLevel = isNull(tasks.parentId);

/** Goal rows with what their progress methods count (milestones; linked top-level tasks). */
export const goalCols = {
  ...getTableColumns(goals),
  milestonesTotal: sql<number>`(select count(*) from public.goal_milestones m where m.goal_id = "goals"."id")`.mapWith(Number),
  milestonesDone: sql<number>`(select count(*) from public.goal_milestones m where m.goal_id = "goals"."id" and m.done)`.mapWith(Number),
  tasksTotal: sql<number>`(select count(*) from public.tasks t where t.goal_id = "goals"."id" and t.parent_id is null)`.mapWith(Number),
  tasksDone: sql<number>`(select count(*) from public.tasks t where t.goal_id = "goals"."id" and t.parent_id is null and t.completed_at is not null)`.mapWith(Number),
};

/** Weekly items with the live state of what they link to (nothing copied). */
export const weeklyItemCols = {
  ...getTableColumns(weeklyItems),
  linkedTaskTitle: sql<string | null>`(select t.title from public.tasks t where t.id = "weekly_items"."task_id")`,
  linkedTaskDone: sql<boolean | null>`(select t.completed_at is not null from public.tasks t where t.id = "weekly_items"."task_id")`,
  linkedGoalTitle: sql<string | null>`(select g.title from public.goals g where g.id = "weekly_items"."goal_id")`,
};

/** Everything the weekly planner needs for one week. */
export function getPlannerWeek(userId: string, weekStart: ISODate) {
  const weekEnd = addDays(weekStart, 6);
  return withUser(userId, async (tx) => {
    const [weekTasks, categories, items, [reflection], weekActivities, reading, types] = await Promise.all([
      tx
        .select(taskListCols)
        .from(tasks)
        .where(and(eq(tasks.userId, userId), eq(tasks.weekStart, weekStart), topLevel))
        .orderBy(asc(tasks.sortOrder), asc(tasks.createdAt)),
      categoriesOf(tx, userId),
      tx
        .select(weeklyItemCols)
        .from(weeklyItems)
        .where(and(eq(weeklyItems.userId, userId), eq(weeklyItems.weekStart, weekStart)))
        .orderBy(asc(weeklyItems.sortOrder), asc(weeklyItems.createdAt)),
      tx
        .select()
        .from(weeklyReflections)
        .where(and(eq(weeklyReflections.userId, userId), eq(weeklyReflections.weekStart, weekStart)))
        .limit(1),
      tx
        .select()
        .from(activities)
        .where(and(eq(activities.userId, userId), between(activities.date, weekStart, weekEnd)))
        .orderBy(asc(activities.date), asc(activities.createdAt)),
      readingOf(tx, userId),
      tx
        .selectDistinct({ type: activities.type })
        .from(activities)
        .where(eq(activities.userId, userId))
        .orderBy(asc(activities.type))
        .limit(50),
    ]);

    return {
      tasks: weekTasks,
      categories,
      priorities: items.filter((i) => i.kind === "priority"),
      goals: items.filter((i) => i.kind === "goal"),
      reflection: reflection ?? null,
      activities: weekActivities,
      reading,
      activityTypes: types.map((a) => a.type),
    };
  }, "getPlannerWeek");
}

export function getCategories(userId: string) {
  return withUser(userId, (tx) => categoriesOf(tx, userId), "getCategories");
}

// ─── Phase 2: tasks, My Day, calendar, habits, goals, dashboard ─────────────

export type TaskView = "today" | "upcoming" | "overdue" | "unplanned" | "all" | "done";
export const TASK_VIEWS: TaskView[] = ["today", "upcoming", "overdue", "unplanned", "all", "done"];

/**
 * Tasks for the Tasks module. Bounded: open views return at most 500 rows,
 * "done" the 200 most recently completed.
 */
export function getTaskList(userId: string, view: TaskView, today: ISODate) {
  return withUser(userId, async (tx) => {
    const open = isNull(tasks.completedAt);
    const mine = and(eq(tasks.userId, userId), topLevel);
    const where = {
      today: and(mine, open, or(eq(tasks.day, today), eq(tasks.deadline, today))),
      upcoming: and(mine, open, or(gt(tasks.day, today), gt(tasks.deadline, today))),
      overdue: and(mine, open, lt(tasks.deadline, today)),
      unplanned: and(mine, open, isNull(tasks.day), isNull(tasks.deadline)),
      all: and(mine, open),
      done: and(mine, isNotNull(tasks.completedAt)),
    }[view];
    const [list, counts, categories] = await Promise.all([
      tx
        .select(taskListCols)
        .from(tasks)
        .where(where)
        .orderBy(...(view === "done" ? [desc(tasks.completedAt)] : [asc(tasks.deadline), asc(tasks.day), asc(tasks.sortOrder)]))
        .limit(view === "done" ? 200 : 500),
      tx
        .select({
        today: sql<number>`count(*) filter (where ${tasks.completedAt} is null and (${tasks.day} = ${today} or ${tasks.deadline} = ${today}))`.mapWith(Number),
        overdue: sql<number>`count(*) filter (where ${tasks.completedAt} is null and ${tasks.deadline} < ${today})`.mapWith(Number),
        open: sql<number>`count(*) filter (where ${tasks.completedAt} is null)`.mapWith(Number),
      })
        .from(tasks)
        .where(mine),
      categoriesOf(tx, userId),
    ]);
    return { tasks: list, categories, counts: counts[0] };
  }, "getTaskList");
}

/** Timed events overlapping local days [from, to] plus all-day events touching them. */
async function eventsBetween(tx: Tx, userId: string, from: ISODate, to: ISODate, timezone: string) {
  const { start, end } = localDayRange(from, to, timezone);
  return tx
    .select()
    .from(calendarEvents)
    .where(
      and(
        eq(calendarEvents.userId, userId),
        or(
          and(eq(calendarEvents.allDay, false), lt(calendarEvents.startsAt, end), gt(calendarEvents.endsAt, start)),
          and(eq(calendarEvents.allDay, true), lte(calendarEvents.startDate, to), gte(calendarEvents.endDate, from)),
        ),
      ),
    )
    .orderBy(asc(calendarEvents.startDate), asc(calendarEvents.startsAt))
    .limit(1000);
}

export function getCalendarRange(userId: string, from: ISODate, to: ISODate, timezone: string) {
  return withUser(userId, async (tx) => {
    const [events, due, categories] = await Promise.all([
      eventsBetween(tx, userId, from, to, timezone),
      // Open tasks with a due date in range: shown as overlays, not copied into events.
      tx
        .select()
        .from(tasks)
        .where(and(eq(tasks.userId, userId), topLevel, isNotNull(tasks.deadline), gte(tasks.deadline, from), lte(tasks.deadline, to)))
        .orderBy(asc(tasks.deadline), asc(tasks.dueTime))
        .limit(500),
      categoriesOf(tx, userId),
    ]);
    return { events, dueTasks: due, categories };
  }, "getCalendarRange");
}

async function activeHabitsWithCheckins(tx: Tx, userId: string, from: ISODate, to: ISODate) {
  const [list, checks] = await Promise.all([
    tx
      .select()
      .from(habits)
      .where(and(eq(habits.userId, userId), isNull(habits.archivedAt)))
      .orderBy(asc(habits.sortOrder), asc(habits.createdAt))
      .limit(100),
    tx
      .select({ habitId: habitCheckins.habitId, date: habitCheckins.date })
      .from(habitCheckins)
      .where(and(eq(habitCheckins.userId, userId), gte(habitCheckins.date, from), lte(habitCheckins.date, to)))
      .limit(20000),
  ]);
  return { habits: list, checkins: list.length ? checks : [] };
}

export function getHabitsPage(userId: string, today: ISODate) {
  return withUser(userId, async (tx) => {
    // 12 weeks of history is enough for streaks shown on screen and the heatmap.
    const from = addDays(today, -83);
    const [active, archived] = await Promise.all([
      activeHabitsWithCheckins(tx, userId, from, today),
      tx
        .select()
        .from(habits)
        .where(and(eq(habits.userId, userId), isNotNull(habits.archivedAt)))
        .orderBy(desc(habits.archivedAt))
        .limit(100),
    ]);
    return { ...active, archived, from };
  }, "getHabitsPage");
}

export function getGoalsPage(userId: string) {
  return withUser(userId, async (tx) => {
    const [list, milestones] = await Promise.all([
      tx
        .select(goalCols)
        .from(goals)
        .where(eq(goals.userId, userId))
        .orderBy(asc(goals.status), asc(goals.deadline), asc(goals.sortOrder))
        .limit(500),
      tx
        .select()
        .from(goalMilestones)
        .where(eq(goalMilestones.userId, userId))
        .orderBy(asc(goalMilestones.sortOrder), asc(goalMilestones.createdAt))
        .limit(5000),
    ]);
    return { goals: list, milestones };
  }, "getGoalsPage");
}

/**
 * My Day. Events, habits and this week's priorities are only read when those
 * modules are on.
 */
export function getMyDay(
  userId: string,
  today: ISODate,
  timezone: string,
  include: { calendar: boolean; habits: boolean; planner?: boolean } = { calendar: true, habits: true, planner: true },
) {
  return withUser(userId, async (tx) => {
    const [planned, due, events, habitData, categories, priorities] = await Promise.all([
      tx
        .select(taskListCols)
        .from(tasks)
        .where(and(eq(tasks.userId, userId), topLevel, eq(tasks.day, today)))
        .orderBy(asc(tasks.sortOrder), asc(tasks.createdAt))
        .limit(300),
      // Due today or overdue and not planned for today: suggestions, not moved automatically.
      tx
        .select(taskListCols)
        .from(tasks)
        .where(
          and(eq(tasks.userId, userId), topLevel, isNull(tasks.completedAt), lte(tasks.deadline, today), or(isNull(tasks.day), ne(tasks.day, today))),
        )
        .orderBy(asc(tasks.deadline), asc(tasks.dueTime))
        .limit(100),
      include.calendar ? eventsBetween(tx, userId, today, today, timezone) : Promise.resolve([]),
      include.habits
        ? activeHabitsWithCheckins(tx, userId, addDays(today, -60), today)
        : Promise.resolve({ habits: [], checkins: [] }),
      categoriesOf(tx, userId),
      include.planner
        ? tx
            .select(weeklyItemCols)
            .from(weeklyItems)
            .where(and(eq(weeklyItems.userId, userId), eq(weeklyItems.weekStart, startOfWeek(today)), eq(weeklyItems.kind, "priority")))
            .orderBy(asc(weeklyItems.sortOrder), asc(weeklyItems.createdAt))
            .limit(20)
        : Promise.resolve([]),
    ]);
    return { planned, due, events, ...habitData, categories, priorities };
  }, "getMyDay");
}

type Layout = typeof dashboardLayouts.$inferSelect;

/**
 * Everything the dashboard needs, in one transaction: the layouts and
 * settings first, then the data for the widgets the active layout shows.
 * `visibleTypes` decides, from the chosen layout, which widget types are shown.
 */
export function getDashboard(
  userId: string,
  opts: { today: ISODate; weekStart: ISODate; timezone: string; activeLayoutId: string | null },
  visibleTypes: (layout: Layout & { config: ReturnType<typeof normaliseLayout> }) => Set<string>,
) {
  const { today, weekStart, timezone } = opts;
  const weekEnd = addDays(weekStart, 6);
  return withUser(userId, async (tx) => {
    const [found, [settings]] = await Promise.all([
      tx
        .select()
        .from(dashboardLayouts)
        .where(eq(dashboardLayouts.userId, userId))
        .orderBy(asc(dashboardLayouts.sortOrder), asc(dashboardLayouts.createdAt))
        .limit(MAX_LAYOUTS),
      tx
        .select({ dashboardLayout: userSettings.dashboardLayout, reminder: userSettings.reminder })
        .from(userSettings)
        .where(eq(userSettings.userId, userId))
        .limit(1),
    ]);
    // First visit: create the first layout (converting the Phase 1 Home layout once).
    let list = found;
    if (!list.length) {
      const legacy = settings?.dashboardLayout;
      const config = Array.isArray(legacy) && legacy.length ? fromLegacy(legacy) : defaultLayoutConfig();
      const [created] = await tx.insert(dashboardLayouts).values({ userId, name: "My dashboard", config, sortOrder: 1 }).returning();
      await tx.update(userSettings).set({ activeLayoutId: created.id }).where(eq(userSettings.userId, userId));
      list = [created];
    }
    const layouts = list.map((l) => ({ ...l, config: normaliseLayout(l.config) }));
    const active = layouts.find((l) => l.id === opts.activeLayoutId) ?? layouts[0];
    const needs = visibleTypes(active);
    const wants = (family: keyof typeof WIDGET_DATA_NEEDS) => WIDGET_DATA_NEEDS[family].some((t) => needs.has(t));
    const none = <T,>() => Promise.resolve([] as T[]);

    const [weekTasks, categories, priorities, upcoming, reading, weekActivities, dueToday, agendaEvents, agendaDue, habitData, activeGoals] =
      await Promise.all([
        wants("weekTasks")
          ? tx
              .select(taskListCols)
              .from(tasks)
              .where(and(eq(tasks.userId, userId), topLevel, eq(tasks.weekStart, weekStart)))
              .orderBy(asc(tasks.sortOrder), asc(tasks.createdAt))
          : none<Task>(),
        wants("categories") ? categoriesOf(tx, userId) : none<TaskCategory>(),
        wants("priorities")
          ? tx
              .select(weeklyItemCols)
              .from(weeklyItems)
              .where(and(eq(weeklyItems.userId, userId), eq(weeklyItems.weekStart, weekStart), eq(weeklyItems.kind, "priority")))
              .orderBy(asc(weeklyItems.sortOrder), asc(weeklyItems.createdAt))
          : none<WeeklyItem>(),
        // Open tasks with a deadline in the next 14 days, plus anything overdue.
        wants("upcoming")
          ? tx
              .select()
              .from(tasks)
              .where(
                and(eq(tasks.userId, userId), topLevel, isNull(tasks.completedAt), isNotNull(tasks.deadline), lte(tasks.deadline, addDays(today, 14))),
              )
              .orderBy(asc(tasks.deadline))
              .limit(8)
          : none<Task>(),
        wants("reading") ? readingOf(tx, userId) : none<Book>(),
        wants("activities")
          ? tx
              .select()
              .from(activities)
              .where(and(eq(activities.userId, userId), between(activities.date, weekStart, weekEnd)))
              .orderBy(asc(activities.date))
          : none<Activity>(),
        // Open tasks due today that were planned on another day (or unscheduled).
        needs.has("today")
          ? tx
              .select(taskListCols)
              .from(tasks)
              .where(and(eq(tasks.userId, userId), topLevel, eq(tasks.deadline, today), or(isNull(tasks.day), ne(tasks.day, today)), isNull(tasks.completedAt)))
          : none<Task>(),
        wants("agenda") ? eventsBetween(tx, userId, today, addDays(today, 6), timezone) : none<CalendarEvent>(),
        wants("agenda")
          ? tx
              .select()
              .from(tasks)
              .where(and(eq(tasks.userId, userId), topLevel, isNull(tasks.completedAt), gte(tasks.deadline, today), lte(tasks.deadline, addDays(today, 6))))
              .orderBy(asc(tasks.deadline), asc(tasks.dueTime))
              .limit(50)
          : none<Task>(),
        wants("habits") ? activeHabitsWithCheckins(tx, userId, addDays(today, -60), today) : Promise.resolve(null),
        wants("goals")
          ? tx
              .select(goalCols)
              .from(goals)
              .where(and(eq(goals.userId, userId), eq(goals.status, "active")))
              .orderBy(asc(goals.deadline), asc(goals.sortOrder))
              .limit(8)
          : none<Goal>(),
      ]);

    const todayTasks = weekTasks.filter((t) => t.day === today);
    return {
      layouts,
      activeId: active.id,
      loadedTypes: [...needs].filter((t) => DATA_WIDGET_TYPES.has(t)),
      data: {
        reminder: settings?.reminder ?? null,
        weekTasks,
        todayTasks: [...todayTasks, ...dueToday.filter((t) => !todayTasks.some((x) => x.id === t.id))],
        categories,
        priorities,
        upcoming,
        reading,
        activities: weekActivities,
        ...(wants("agenda") ? { agendaEvents, agendaDue } : {}),
        ...(habitData ?? {}),
        ...(wants("goals") ? { goals: activeGoals } : {}),
      },
    };
  }, "getDashboard");
}
