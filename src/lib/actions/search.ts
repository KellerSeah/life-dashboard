"use server";

import { and, asc, desc, eq, ilike, isNull } from "drizzle-orm";
import { z } from "zod";
import { withUser } from "@/lib/db";
import { calendarEvents, goals, habits, tasks } from "@/lib/db/schema";
import { requireUserForAction } from "@/lib/auth/session";
import { instantToZoned } from "@/lib/time";
import { run } from "./run";

/**
 * Command-palette search across the signed-in user's own tasks, events,
 * habits and goals. Runs under RLS like every other read, with an explicit
 * owner filter, bounded results and LIKE wildcards escaped.
 */
export type SearchHit = { kind: "task" | "event" | "habit" | "goal"; id: string; title: string; href: string; meta?: string | null };

const query = z.string().trim().min(1).max(100);
const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export async function searchWorkspace(q: string) {
  return run<SearchHit[]>(async () => {
    const me = await requireUserForAction();
    const term = query.parse(q);
    const pattern = `%${escapeLike(term)}%`;
    return withUser(me.id, async (tx) => {
      const t = await tx
        .select({ id: tasks.id, title: tasks.title, deadline: tasks.deadline, done: tasks.completedAt })
        .from(tasks)
        .where(and(eq(tasks.userId, me.id), ilike(tasks.title, pattern)))
        .orderBy(asc(tasks.completedAt), desc(tasks.updatedAt))
        .limit(8);
      const e = await tx
        .select({ id: calendarEvents.id, title: calendarEvents.title, startDate: calendarEvents.startDate, startsAt: calendarEvents.startsAt })
        .from(calendarEvents)
        .where(and(eq(calendarEvents.userId, me.id), ilike(calendarEvents.title, pattern)))
        .orderBy(desc(calendarEvents.updatedAt))
        .limit(6);
      const h = await tx
        .select({ id: habits.id, name: habits.name })
        .from(habits)
        .where(and(eq(habits.userId, me.id), isNull(habits.archivedAt), ilike(habits.name, pattern)))
        .limit(5);
      const g = await tx
        .select({ id: goals.id, title: goals.title, status: goals.status })
        .from(goals)
        .where(and(eq(goals.userId, me.id), ilike(goals.title, pattern)))
        .limit(5);
      return [
        ...t.map((x) => ({ kind: "task" as const, id: x.id, title: x.title, href: `${x.done ? "/tasks/done" : "/tasks/all"}?open=${x.id}`, meta: x.done ? "Done" : x.deadline ? `Due ${x.deadline}` : null })),
        ...e.map((x) => {
          const day = x.startDate ?? (x.startsAt ? instantToZoned(x.startsAt, me.timezone).date : "");
          return { kind: "event" as const, id: x.id, title: x.title, href: `/calendar/${day}?open=${x.id}`, meta: day };
        }),
        ...h.map((x) => ({ kind: "habit" as const, id: x.id, title: x.name, href: `/habits`, meta: null })),
        ...g.map((x) => ({ kind: "goal" as const, id: x.id, title: x.title, href: `/goals?open=${x.id}`, meta: x.status === "active" ? null : x.status })),
      ];
    });
  });
}
