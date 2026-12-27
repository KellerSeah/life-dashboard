"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import type { z } from "zod";
import { withUser } from "@/lib/db";
import { calendarEvents, type CalendarEvent } from "@/lib/db/schema";
import { requireUserForAction } from "@/lib/auth/session";
import { eventInput, uuid } from "@/lib/schemas";
import { zonedToInstant } from "@/lib/time";
import { run, UserFacingError } from "./run";

// Pattern: verified session → Zod → withUser (RLS) → explicit owner filter.
// Timed events are converted to instants in the user's *saved* timezone.

const refresh = () => revalidatePath("/", "layout");

type EventInput = z.input<typeof eventInput>;

function toRow(data: z.output<typeof eventInput>, timezone: string) {
  if (data.allDay) {
    return { ...base(data), allDay: true, startDate: data.startDate, endDate: data.endDate, startsAt: null, endsAt: null, timezone };
  }
  const startsAt = zonedToInstant(data.startDate, data.startTime!, timezone);
  const endsAt = zonedToInstant(data.endDate, data.endTime!, timezone);
  if (endsAt <= startsAt) throw new UserFacingError("The end time must be after the start time.");
  if (endsAt.getTime() - startsAt.getTime() > 31 * 86_400_000) throw new UserFacingError("An event can last at most 31 days.");
  return { ...base(data), allDay: false, startsAt, endsAt, startDate: null, endDate: null, timezone };
}

const base = (d: z.output<typeof eventInput>) => ({ title: d.title, description: d.description, location: d.location });

export async function createEvent(input: EventInput) {
  return run<CalendarEvent>(async () => {
    const me = await requireUserForAction();
    const data = eventInput.parse(input);
    const [row] = await withUser(me.id, (tx) =>
      tx.insert(calendarEvents).values({ ...toRow(data, me.timezone), userId: me.id }).returning(),
    );
    refresh();
    return row;
  });
}

export async function updateEvent(id: string, input: EventInput) {
  return run<CalendarEvent>(async () => {
    const me = await requireUserForAction();
    uuid.parse(id);
    const data = eventInput.parse(input);
    const [row] = await withUser(me.id, (tx) =>
      tx
        .update(calendarEvents)
        .set({ ...toRow(data, me.timezone), updatedAt: new Date() })
        .where(and(eq(calendarEvents.id, id), eq(calendarEvents.userId, me.id)))
        .returning(),
    );
    if (!row) throw new UserFacingError("That event no longer exists.");
    refresh();
    return row;
  });
}

export async function deleteEvent(id: string) {
  return run(async () => {
    const me = await requireUserForAction();
    uuid.parse(id);
    await withUser(me.id, (tx) => tx.delete(calendarEvents).where(and(eq(calendarEvents.id, id), eq(calendarEvents.userId, me.id))));
    refresh();
  });
}
