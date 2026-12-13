import { describe, expect, it } from "vitest";
import type { Goal, PlannedItem, WeekPlan } from "@/domain/types";
import { assessGoals, goalMoments, sessionGoalMarks } from "./index";
import { G, goal, lift, record, run, sets, week } from "./test-fixtures";

const TODAY = "2026-12-13"; // Sunday; Q4's last training week starts Dec 27
const RECORDS = [record("squat_1rm", 215), record("bench_1rm", 215), record("pullup_max_reps", 12), record("longest_run_mi", 10)];

const squat = goal({ kind: "lift_1rm", lift: "squat", target: 225, quarter: "2026-Q4", label: "Squat 1RM" });
const bench = goal({ kind: "lift_1rm", lift: "bench", target: 225, quarter: "2026-Q4", label: "Bench 1RM" });
const pullups = goal({ kind: "pullup_reps", target: 12, unit: "reps", quarter: "2026-Q4", label: "Pull-ups" });

/** The three weeks from Dec 13 with Mon squat, Tue bench and Thu pull-ups; `last` replaces the Dec 27 week's days. */
function plans(last: Record<number, PlannedItem[]> = {}, first: Record<number, PlannedItem[]> = {}): WeekPlan[] {
  const days = (over: Record<number, PlannedItem[]>) => ({
    1: { kind: "strength" as const, items: over[1] ?? [lift("squat", sets(185, 5, 5))] },
    2: { kind: "strength" as const, items: over[2] ?? [lift("bench", sets(175, 5, 5))] },
    4: { kind: "strength" as const, items: over[4] ?? [lift("pullup", sets(null, 10, 9))] },
    6: { kind: "run" as const, items: over[6] ?? [run(8)] },
  });
  return [week("2026-12-13", days(first)), week("2026-12-20", days({})), week("2026-12-27", days(last))];
}

function moments(goals: Goal[], weeks: WeekPlan[], today = TODAY) {
  const assessments = assessGoals({ goals, records: RECORDS, logs: [], weights: [], timeOff: [], guardrails: G, today });
  return goalMoments({ goals, assessments, plans: weeks, today });
}

describe("goalMoments", () => {
  it("flags the real Dec 28 squat test that tops out at 190 as short", () => {
    const weeks = plans({ 1: [lift("squat", [...sets(165, 3), ...sets(180, 1), ...sets(190, 1)], true)] });
    const [m] = moments([squat], weeks);
    expect(m).toMatchObject({ kind: "short_test", goalId: squat.id, date: "2026-12-28", planned: 190 });
    expect(m.kind === "short_test" && m.sessionId).toBe(weeks[2].sessions[1].id);
  });

  it("finds the attempt day when a test works up to the target", () => {
    const weeks = plans({ 1: [lift("squat", [...sets(185, 3), ...sets(205, 1), ...sets(215, 1), ...sets(225, 1)], true)] });
    expect(moments([squat], weeks)).toEqual([
      { kind: "attempt", goalId: squat.id, date: "2026-12-28", sessionId: weeks[2].sessions[1].id, planned: 225, alreadyMet: false },
    ]);
  });

  it("prefers an attempt over an earlier short test, and ignores past days", () => {
    const short = lift("squat", sets(190, 1), true);
    const hit = lift("squat", sets(225, 1), true);
    const weeks = plans({ 1: [hit] }, { 1: [short] });
    expect(moments([squat], weeks)[0]).toMatchObject({ kind: "attempt", date: "2026-12-28" });
    expect(moments([squat], plans({}, { 1: [hit] }), "2026-12-15")[0]).toMatchObject({ kind: "projected" }); // a past attempt is not "missing"
  });

  it("is missing when the quarter's last week is planned with no attempt, else projected", () => {
    expect(moments([bench], plans())).toEqual([{ kind: "missing", goalId: bench.id }]);
    expect(moments([bench], plans().slice(0, 2))).toEqual([{ kind: "projected", goalId: bench.id, weekStart: "2026-12-27" }]);
  });

  it("marks an already-met goal only on a test, with alreadyMet and no missing state", () => {
    expect(moments([pullups], plans({ 4: [lift("pullup", sets(null, 12, 12))] }))).toEqual([]);
    const [m] = moments([pullups], plans({ 4: [lift("pullup", sets(null, 12), true)] }));
    expect(m).toMatchObject({ kind: "attempt", date: "2026-12-31", planned: 12, alreadyMet: true });
  });

  it("matches runs by distance and races by goal distance; mileage only projects", () => {
    const long = goal({ kind: "run_distance", target: 13.1, unit: "mi", quarter: "2026-Q4" });
    const half = goal({ kind: "race_time", target: 6300, unit: "sec", raceDistanceMi: 13.1, direction: "down", quarter: "2026-Q4" });
    const mileage = goal({ kind: "weekly_mileage", target: 25, unit: "mi_per_week", quarter: "2026-Q4" });
    const race: PlannedItem = { type: "run", runType: "race", distanceMi: 13.11, paceSecPerMi: null, structure: null };
    const [l, h, w] = moments([long, half, mileage], plans({ 6: [race] }));
    expect(l).toMatchObject({ kind: "attempt", date: "2027-01-02", planned: 13.11 });
    expect(h).toMatchObject({ kind: "attempt", date: "2027-01-02", planned: 6300 });
    expect(w).toBeUndefined(); // no current mileage, so no projection either
  });

  it("only counts sessions in the goal's own training quarter", () => {
    const q1 = { ...squat, id: "q1", quarter: "2027-Q1" };
    expect(moments([q1], plans({ 1: [lift("squat", sets(225, 1), true)] }))[0]).toMatchObject({ kind: "projected", weekStart: "2027-01-03" });
  });
});

describe("sessionGoalMarks", () => {
  it("marks attempts, short tests and done days on any session", () => {
    const weeks = plans({ 1: [lift("squat", sets(225, 1), true)], 2: [lift("bench", sets(180, 1), true)] });
    const goals = [squat, bench];
    const assessments = assessGoals({ goals, records: RECORDS, logs: [], weights: [], timeOff: [], guardrails: G, today: TODAY });
    const [mon, tue] = [weeks[2].sessions[1], weeks[2].sessions[2]];
    expect(sessionGoalMarks(mon, goals, assessments)).toMatchObject([{ goal: squat, state: "attempt", planned: 225, done: false }]);
    expect(sessionGoalMarks(tue, goals, assessments)).toMatchObject([{ goal: bench, state: "short", planned: 180 }]);
    expect(sessionGoalMarks({ ...mon, status: "done" }, goals, assessments)[0].done).toBe(true);
    expect(sessionGoalMarks(weeks[0].sessions[1], goals, assessments)).toEqual([]);
  });
});
