import type { Metadata } from "next";
import { requireUser } from "@/lib/auth/session";
import { getHabitsPage } from "@/lib/queries";
import { todayInTimeZone } from "@/lib/dates";
import { isModuleActive, resolveModules } from "@/lib/modules";
import { ModuleOff } from "@/components/layout/module-off";
import { HabitsView } from "@/components/habits/habits-view";

export const metadata: Metadata = { title: "Habits" };

export default async function HabitsPage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const user = await requireUser();
  if (!isModuleActive(resolveModules(user.workspace.modules), "habits")) return <ModuleOff id="habits" />;
  const today = todayInTimeZone(user.timezone);
  const [data, query] = await Promise.all([getHabitsPage(user.id, today), searchParams]);
  return <HabitsView today={today} openNew={query.new === "1"} {...data} />;
}
