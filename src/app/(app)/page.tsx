import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { getDashboard } from "@/lib/queries";
import { startOfWeek, todayInTimeZone } from "@/lib/dates";
import { resolveModules } from "@/lib/modules";
import { widgetVisibility } from "@/lib/dashboard";
import { Dashboard } from "@/components/dashboard/dashboard";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const user = await requireUser();
  if (!user.workspace.onboarded) redirect("/welcome");
  const today = todayInTimeZone(user.timezone);
  const weekStart = startOfWeek(today);
  const mods = resolveModules(user.workspace.modules);

  const { layouts, activeId, loadedTypes, data } = await getDashboard(
    user.id,
    { today, weekStart, timezone: user.timezone, activeLayoutId: user.workspace.activeLayoutId },
    // Load only the data families the active layout actually shows.
    (active) => new Set(active.config.widgets.filter((w) => widgetVisibility(w, mods) === "visible").map((w) => w.type)),
  );
  const active = layouts.find((l) => l.id === activeId)!;

  return (
    <Dashboard
      key={active.id}
      name={user.name}
      layouts={layouts.map((l) => ({ id: l.id, name: l.name, revision: l.revision, config: l.config }))}
      activeId={active.id}
      modules={user.workspace.modules}
      loadedTypes={loadedTypes}
      data={{ timezone: user.timezone, today, weekStart, ...data }}
    />
  );
}
