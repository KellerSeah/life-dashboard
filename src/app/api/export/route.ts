import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { withUser } from "@/lib/db";
import {
  activities,
  books,
  calendarEvents,
  dashboardLayouts,
  goalMilestones,
  goals,
  habitCheckins,
  habits,
  profiles,
  taskCategories,
  tasks,
  userSettings,
  weeklyItems,
  weeklyReflections,
} from "@/lib/db/schema";
import { getCurrentUser } from "@/lib/auth/session";
import { todayInTimeZone } from "@/lib/dates";
import { enforceRateLimit, RateLimitError } from "@/lib/rate-limit";
import { logError } from "@/lib/actions/run";

export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store, private", Pragma: "no-cache" };

/**
 * Full JSON backup of the signed-in owner's data, read under RLS. Contains no
 * credentials: authentication data lives in Supabase Auth and is never read.
 */
export async function GET() {
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: noStore });

  try {
    await enforceRateLimit("exportPerUser", me.id);
  } catch (err) {
    if (err instanceof RateLimitError) {
      return NextResponse.json(
        { error: "Too many exports. Try again later." },
        { status: 429, headers: { ...noStore, "Retry-After": String(err.retryAfterSeconds) } },
      );
    }
    logError("export", err);
    return NextResponse.json({ error: "Export failed." }, { status: 500, headers: noStore });
  }

  try {
    const data = await withUser(me.id, async (tx) => {
      const strip = <T extends { userId: string }>(rows: T[]) =>
        rows.map((row) => {
          const { userId, ...rest } = row;
          void userId;
          return rest;
        });
      const [profile] = await tx.select({ name: profiles.name, createdAt: profiles.createdAt }).from(profiles).where(eq(profiles.id, me.id));
      return {
        profile: { ...profile, email: me.email },
        settings: strip(await tx.select().from(userSettings).where(eq(userSettings.userId, me.id)))[0] ?? null,
        taskCategories: strip(await tx.select().from(taskCategories).where(eq(taskCategories.userId, me.id))),
        tasks: strip(await tx.select().from(tasks).where(eq(tasks.userId, me.id))),
        weeklyItems: strip(await tx.select().from(weeklyItems).where(eq(weeklyItems.userId, me.id))),
        weeklyReflections: strip(await tx.select().from(weeklyReflections).where(eq(weeklyReflections.userId, me.id))),
        activities: strip(await tx.select().from(activities).where(eq(activities.userId, me.id))),
        books: strip(await tx.select().from(books).where(eq(books.userId, me.id))),
        calendarEvents: strip(await tx.select().from(calendarEvents).where(eq(calendarEvents.userId, me.id))),
        habits: strip(await tx.select().from(habits).where(eq(habits.userId, me.id))),
        habitCheckins: strip(await tx.select().from(habitCheckins).where(eq(habitCheckins.userId, me.id))),
        goals: strip(await tx.select().from(goals).where(eq(goals.userId, me.id))),
        goalMilestones: strip(await tx.select().from(goalMilestones).where(eq(goalMilestones.userId, me.id))),
        dashboardLayouts: strip(await tx.select().from(dashboardLayouts).where(eq(dashboardLayouts.userId, me.id))),
      };
    });

    // `app` is a stable format identifier for backup files, not display branding: keep it unchanged.
    const payload = { app: "life-dashboard", version: 3, exportedAt: new Date().toISOString(), ...data };
    const filename = `life-dashboard-backup-${todayInTimeZone(me.timezone)}.json`;
    return new NextResponse(JSON.stringify(payload, null, 2), {
      headers: {
        ...noStore,
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (err) {
    logError("export", err);
    return NextResponse.json({ error: "Export failed." }, { status: 500, headers: noStore });
  }
}
