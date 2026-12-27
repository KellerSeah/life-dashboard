import type { Metadata } from "next";
import { requireUser } from "@/lib/auth/session";
import { getGoalsPage } from "@/lib/queries";
import { todayInTimeZone } from "@/lib/dates";
import { isModuleActive, resolveModules } from "@/lib/modules";
import { ModuleOff } from "@/components/layout/module-off";
import { GoalsView } from "@/components/goals/goals-view";

export const metadata: Metadata = { title: "Goals" };

export default async function GoalsPage({ searchParams }: { searchParams: Promise<{ new?: string; open?: string }> }) {
  const user = await requireUser();
  if (!isModuleActive(resolveModules(user.workspace.modules), "goals")) return <ModuleOff id="goals" />;
  const [data, query] = await Promise.all([getGoalsPage(user.id), searchParams]);
  return <GoalsView today={todayInTimeZone(user.timezone)} openNew={query.new === "1"} openId={query.open ?? null} {...data} />;
}
