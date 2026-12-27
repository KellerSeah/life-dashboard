import type { Goal } from "@/lib/db/schema";

export type ProgressCounts = { milestonesDone?: number; milestonesTotal?: number; tasksDone?: number; tasksTotal?: number };

/**
 * Progress 0–100, by the method the user chose (Refinement 1.3):
 * - quantity goals: current / target;
 * - completion goals: `manual` = the number the user set; `milestones` = share
 *   of milestones done; `tasks` = share of linked top-level tasks done.
 * A method is never switched automatically, and linked tasks count only when
 * the user picked "tasks". With nothing to count yet, it's 0.
 */
export function goalPercent(
  g: Pick<Goal, "kind" | "progress" | "currentValue" | "targetValue" | "status"> & { progressMethod?: Goal["progressMethod"] },
  counts: ProgressCounts = {},
): number {
  if (g.status === "completed") return 100;
  if (g.kind === "completion") {
    const share = (done = 0, total = 0) => (total > 0 ? Math.round((done / total) * 100) : 0);
    if (g.progressMethod === "milestones") return share(counts.milestonesDone, counts.milestonesTotal);
    if (g.progressMethod === "tasks") return share(counts.tasksDone, counts.tasksTotal);
    return Math.max(0, Math.min(100, g.progress));
  }
  const t = Number(g.targetValue);
  const c = Number(g.currentValue ?? 0);
  if (!(t > 0)) return 0;
  return Math.max(0, Math.min(100, Math.round((c / t) * 100)));
}

const fmt = new Intl.NumberFormat("en-SG", { maximumFractionDigits: 2 });
export const formatAmount = (v: string | number | null) => fmt.format(Number(v ?? 0));

export function goalPeriodLabel(g: Pick<Goal, "timeframe" | "periodYear" | "periodQuarter">): string {
  if (g.timeframe === "year") return `${g.periodYear}`;
  if (g.timeframe === "quarter") return `Q${g.periodQuarter} ${g.periodYear}`;
  return "No timeframe";
}
