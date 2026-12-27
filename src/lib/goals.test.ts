import { describe, expect, it } from "vitest";
import { goalPercent } from "./goals";

const base = { kind: "completion" as const, progress: 40, currentValue: null, targetValue: null, status: "active" as const };

describe("goal progress methods (Refinement 1.3)", () => {
  it("manual keeps the number the user set, even when tasks and milestones exist", () => {
    expect(goalPercent({ ...base, progressMethod: "manual" }, { tasksDone: 9, tasksTotal: 10, milestonesDone: 1, milestonesTotal: 1 })).toBe(40);
    expect(goalPercent(base)).toBe(40); // no method stored = manual
  });

  it("milestones and linked tasks count their own share, rounded", () => {
    expect(goalPercent({ ...base, progressMethod: "milestones" }, { milestonesDone: 1, milestonesTotal: 3 })).toBe(33);
    expect(goalPercent({ ...base, progressMethod: "tasks" }, { tasksDone: 3, tasksTotal: 4 })).toBe(75);
  });

  it("is 0 with nothing to count yet, never the stale manual number", () => {
    expect(goalPercent({ ...base, progressMethod: "tasks" }, {})).toBe(0);
    expect(goalPercent({ ...base, progressMethod: "milestones" }, { milestonesDone: 0, milestonesTotal: 0 })).toBe(0);
  });

  it("quantity goals ignore the method; completed goals are 100%", () => {
    expect(goalPercent({ ...base, kind: "quantity", currentValue: "5", targetValue: "20", progressMethod: "tasks" }, { tasksDone: 1, tasksTotal: 1 })).toBe(25);
    expect(goalPercent({ ...base, status: "completed", progressMethod: "tasks" }, { tasksDone: 0, tasksTotal: 4 })).toBe(100);
  });
});
