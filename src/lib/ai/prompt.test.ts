import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, type CoachContext } from "@/domain/types";
import { assessGoals } from "@/lib/plan";
import { G, goal, lift, record, sets, week } from "@/lib/plan/test-fixtures";
import { serializeContext } from "./prompt";

describe("serializeContext", () => {
  it("lists goal attempts and the projected attempt week", () => {
    const today = "2026-12-13";
    const squat = goal({ id: "g-squat", kind: "lift_1rm", lift: "squat", target: 225, quarter: "2026-Q4", label: "Squat 1RM" });
    const bench = goal({ id: "g-bench", kind: "lift_1rm", lift: "bench", target: 225, quarter: "2026-Q4", label: "Bench 1RM" });
    const goals = [squat, bench];
    const records = [record("squat_1rm", 215), record("bench_1rm", 215)];
    const assessments = assessGoals({ goals, records, logs: [], weights: [], timeOff: [], guardrails: G, today });
    const last = week("2026-12-27", { 1: { kind: "strength", items: [lift("squat", sets(225, 1), true)] } });
    const ctx: CoachContext = {
      today,
      quarter: "2026-Q4",
      weekNumber: 11,
      settings: DEFAULT_SETTINGS,
      goals,
      goalChanges: [],
      assessments,
      currentWeek: week("2026-12-13", {}),
      upcomingWeeks: [week("2026-12-20", {}), last],
      lastWeekReview: null,
      recentLogs: [],
      records,
      weights: [],
      timeOff: [],
    };
    const text = serializeContext(ctx);
    expect(text).toContain("projected attempt week 2026-12-27");
    expect(text).toContain(
      `GOAL ATTEMPTS:\n- 2026-Q4 Squat 1RM 225 lb: attempt planned Mon 2026-12-28 [sessionId ${last.sessions[1].id}], top 225 lb\n- 2026-Q4 Bench 1RM 225 lb: MISSING`,
    );
  });
});
