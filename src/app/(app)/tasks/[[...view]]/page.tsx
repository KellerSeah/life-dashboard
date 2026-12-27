import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { getTaskList, TASK_VIEWS, type TaskView } from "@/lib/queries";
import { todayInTimeZone } from "@/lib/dates";
import { isModuleActive, resolveModules } from "@/lib/modules";
import { ModuleOff } from "@/components/layout/module-off";
import { TasksView } from "@/components/tasks/tasks-view";

export const metadata: Metadata = { title: "Tasks" };

/** /tasks → Today; /tasks/upcoming, /overdue, /unplanned, /all, /done. The view is in the path (see ARCHITECTURE.md). */
export default async function TasksPage({
  params,
  searchParams,
}: {
  params: Promise<{ view?: string[] }>;
  searchParams: Promise<{ new?: string; open?: string }>;
}) {
  const user = await requireUser();
  if (!isModuleActive(resolveModules(user.workspace.modules), "tasks")) return <ModuleOff id="tasks" />;
  const [{ view: seg }, query] = await Promise.all([params, searchParams]);
  if (seg && (seg.length > 1 || !TASK_VIEWS.includes(seg[0] as TaskView))) notFound();
  const view = (seg?.[0] as TaskView | undefined) ?? "today";
  const today = todayInTimeZone(user.timezone);
  const data = await getTaskList(user.id, view, today);
  return <TasksView key={view} view={view} today={today} openNew={query.new === "1"} openId={query.open ?? null} {...data} />;
}
