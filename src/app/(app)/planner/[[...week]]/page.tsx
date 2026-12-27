import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { getPlannerWeek } from "@/lib/queries";
import { isISODate, startOfWeek, todayInTimeZone, weekDays } from "@/lib/dates";
import { isModuleActive, moduleConfig, resolveModules } from "@/lib/modules";
import { PlannerView } from "@/components/planner/planner-view";
import { ModuleOff } from "@/components/layout/module-off";

export const metadata: Metadata = { title: "Weekly Planner" };

type Params = Promise<{ week?: string[] }>;
type SearchParams = Promise<{ view?: string; day?: string }>;

/**
 * /planner            → the current week
 * /planner/2026-11-30 → the week containing that date
 *
 * The week lives in the path (not the query string) so moving between weeks
 * is a real route change; view (?view=) and selected day (?day=) are UI state.
 */
export default async function PlannerPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const user = await requireUser();
  const modules = resolveModules(user.workspace.modules);
  if (!isModuleActive(modules, "planner")) return <ModuleOff id="planner" />;
  const { defaultView } = moduleConfig<{ defaultView: "week" | "day" | "category" }>(modules, "planner");
  const [{ week }, query] = await Promise.all([params, searchParams]);
  const today = todayInTimeZone(user.timezone);
  const currentWeek = startOfWeek(today);

  if (week && (week.length > 1 || !isISODate(week[0]))) notFound();
  const requested = week?.[0];
  const weekStart = requested ? startOfWeek(requested) : currentWeek;
  // Canonicalise: any date → its Monday; the current week → /planner.
  if (requested && (requested !== weekStart || weekStart === currentWeek)) {
    const qs = new URLSearchParams(query as Record<string, string>).toString();
    const base = weekStart === currentWeek ? "/planner" : `/planner/${weekStart}`;
    redirect(qs ? `${base}?${qs}` : base);
  }

  const view = query.view === "week" || query.view === "day" || query.view === "category" ? query.view : defaultView;
  const days = weekDays(weekStart);
  const selectedDay =
    query.day === "anytime"
      ? "anytime"
      : isISODate(query.day) && days.includes(query.day)
        ? query.day
        : days.includes(today)
          ? today
          : weekStart;

  const data = await getPlannerWeek(user.id, weekStart);

  return (
    <PlannerView
      key={weekStart}
      weekStart={weekStart}
      today={today}
      currentWeek={currentWeek}
      view={view}
      defaultView={defaultView}
      selectedDay={selectedDay}
      {...data}
    />
  );
}
