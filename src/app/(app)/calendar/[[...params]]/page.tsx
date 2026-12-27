import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { getCalendarRange } from "@/lib/queries";
import { addDays, isISODate, startOfWeek, todayInTimeZone } from "@/lib/dates";
import { isModuleActive, resolveModules } from "@/lib/modules";
import { ModuleOff } from "@/components/layout/module-off";
import { CalendarView, type CalView } from "@/components/calendar/calendar-view";

export const metadata: Metadata = { title: "Calendar" };

const VIEWS: CalView[] = ["month", "week", "agenda"];

/**
 * /calendar                     month containing today
 * /calendar/2026-12-04          month containing that date
 * /calendar/week/2026-12-04     week containing that date
 * /calendar/agenda/2026-12-04   two weeks from that date
 * View and date are path segments so changing them is a real navigation.
 */
export default async function CalendarPage({
  params,
  searchParams,
}: {
  params: Promise<{ params?: string[] }>;
  searchParams: Promise<{ new?: string; open?: string }>;
}) {
  const user = await requireUser();
  if (!isModuleActive(resolveModules(user.workspace.modules), "calendar")) return <ModuleOff id="calendar" />;
  const [{ params: seg = [] }, query] = await Promise.all([params, searchParams]);
  const today = todayInTimeZone(user.timezone);

  let view: CalView = "month";
  let rest = seg;
  if (seg[0] && VIEWS.includes(seg[0] as CalView)) {
    view = seg[0] as CalView;
    rest = seg.slice(1);
  }
  if (rest.length > 1 || (rest[0] && !isISODate(rest[0]))) notFound();
  const date = rest[0] ?? today;
  if (date < "1900-01-01" || date > "2200-12-31") notFound();

  let from: string;
  let days: number;
  if (view === "month") {
    from = startOfWeek(`${date.slice(0, 7)}-01`);
    days = 42;
  } else if (view === "week") {
    from = startOfWeek(date);
    days = 7;
  } else {
    from = date;
    days = 14;
  }
  const to = addDays(from, days - 1);
  const data = await getCalendarRange(user.id, from, to, user.timezone);

  return (
    <CalendarView
      key={`${view}-${from}`}
      view={view}
      date={date}
      from={from}
      days={days}
      today={today}
      timezone={user.timezone}
      openNew={query.new === "1"}
      openId={query.open ?? null}
      {...data}
    />
  );
}
