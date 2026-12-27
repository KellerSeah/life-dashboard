import type { Metadata } from "next";
import { requireUser } from "@/lib/auth/session";
import { getMyDay } from "@/lib/queries";
import { todayInTimeZone } from "@/lib/dates";
import { isModuleActive, resolveModules } from "@/lib/modules";
import { ModuleOff } from "@/components/layout/module-off";
import { MyDayView } from "@/components/my-day/my-day-view";

export const metadata: Metadata = { title: "My Day" };

export default async function MyDayPage() {
  const user = await requireUser();
  const mods = resolveModules(user.workspace.modules);
  if (!isModuleActive(mods, "my-day")) return <ModuleOff id="my-day" />;
  const today = todayInTimeZone(user.timezone);
  const showCalendar = isModuleActive(mods, "calendar");
  const showHabits = isModuleActive(mods, "habits");
  const showPlanner = isModuleActive(mods, "planner");
  // Turned-off modules aren't queried.
  const data = await getMyDay(user.id, today, user.timezone, { calendar: showCalendar, habits: showHabits, planner: showPlanner });
  return (
    <MyDayView
      today={today}
      timezone={user.timezone}
      showCalendar={showCalendar}
      showHabits={showHabits}
      showPlanner={showPlanner}
      {...data}
    />
  );
}
