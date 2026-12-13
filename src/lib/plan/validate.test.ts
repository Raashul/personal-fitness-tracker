import { describe, expect, it } from "vitest";
import type { Goal, GuardrailViolation, PersonalRecord, PlannedItem, SessionLog, TimeOff, WeekPlan, WeekReview } from "@/domain/types";
import { validateWeekPlan } from "./index";
import { G, goal, lift, log, loggedLift, record, run, sets, week } from "./test-fixtures";

const PREV = "2026-12-06";
const DRAFT = "2026-12-13";

type Days = { bench?: PlannedItem[]; pullups?: PlannedItem[]; tempo?: number; long?: number; extra?: PlannedItem[] };

/** Sun bench · Mon tempo · Tue pull-ups · Wed squat · Thu rest · Fri rest · Sat long run. */
function buildWeek(weekStart: string, d: Days = {}, extra: Partial<WeekPlan> = {}): WeekPlan {
  return week(
    weekStart,
    {
      0: { kind: "strength", items: [...(d.bench ?? [lift("bench", sets(205, 5, 5, 5))]), ...(d.extra ?? [])] },
      1: { kind: "run", items: [run(d.tempo ?? 4, "tempo")] },
      2: { kind: "strength", items: d.pullups ?? [lift("pullup", sets(null, 10, 8, 8))] },
      3: { kind: "strength", items: [lift("squat", sets(275, 5, 5))] },
      6: { kind: "run", items: [run(d.long ?? 8)] },
    },
    extra,
  );
}

const goodDraft = (d: Days = {}) =>
  buildWeek(DRAFT, { bench: [lift("bench", sets(210, 5, 5, 5))], pullups: [lift("pullup", sets(null, 10, 9, 8))], long: 9, ...d });

const RECORDS = [record("bench_1rm", 245), record("squat_1rm", 315)];

function validate(
  draft: WeekPlan,
  opts: {
    previousWeeks?: WeekPlan[];
    lastReview?: WeekReview | null;
    records?: PersonalRecord[];
    logs?: SessionLog[];
    timeOff?: TimeOff[];
    goals?: Goal[];
  } = {},
): GuardrailViolation[] {
  return validateWeekPlan({
    draft,
    previousWeeks: opts.previousWeeks ?? [buildWeek(PREV)],
    lastReview: opts.lastReview ?? null,
    records: opts.records ?? RECORDS,
    logs: opts.logs ?? [],
    timeOff: opts.timeOff ?? [],
    guardrails: G,
    goals: opts.goals ?? [],
  });
}

const codes = (v: GuardrailViolation[]) => v.map((x) => x.code);

function failedReview(movement: "bench" | "pullup", planned: ReturnType<typeof sets>): WeekReview {
  return {
    weekStart: PREV,
    missedSessionIds: [],
    repeatedFailures: [],
    sessions: [
      { plannedSessionId: "x", date: PREV, title: "t", status: "partial", logId: "l", failedMovements: [{ movement, planned, actual: sets(205, 5, 4, 3) }] },
    ],
  };
}

describe("validateWeekPlan", () => {
  it("accepts a sensible progression and does not mutate the draft", () => {
    const draft = goodDraft();
    const before = structuredClone(draft);
    expect(validate(draft)).toEqual([]);
    expect(draft).toEqual(before);
  });

  describe("shape", () => {
    it("needs exactly 7 sessions", () => {
      const draft = goodDraft();
      draft.sessions = draft.sessions.slice(0, 6);
      const v = validate(draft);
      expect(codes(v)).toEqual(["shape", "shape"]);
      expect(v[0].message).toContain("6 sessions");
      expect(v[1].date).toBe("2026-12-19");
    });
    it("rejects duplicate dates and dates outside the week", () => {
      const draft = goodDraft();
      draft.sessions[1] = { ...draft.sessions[1], date: "2026-12-13" };
      draft.sessions[2] = { ...draft.sessions[2], date: "2026-12-20" };
      const v = validate(draft).filter((x) => x.code === "shape");
      expect(v.map((x) => x.date)).toEqual(["2026-12-13", "2026-12-20", "2026-12-14", "2026-12-15"]);
    });
    it("rejects a weekStart that is not a Sunday", () => {
      const draft = buildWeek("2026-12-14");
      expect(validate(draft, { previousWeeks: [] })[0].message).toContain("not a Sunday");
    });
  });

  describe("lift_jump", () => {
    it("flags a top set more than the weekly cap over last week", () => {
      const v = validate(goodDraft({ bench: [lift("bench", sets(225, 3))] }));
      expect(v).toEqual([
        { code: "lift_jump", date: DRAFT, message: "Bench top set 225 is +20 lb over the week of 2026-12-06's 205; max +10." },
      ]);
    });
    it("ignores test items", () => {
      expect(validate(goodDraft({ extra: [lift("bench", sets(250, 1), true)] }))).toEqual([]);
    });
    it("compares with the latest week that had the lift, skipping deloads", () => {
      const deload = buildWeek(PREV, { bench: [lift("bench", sets(165, 5))] }, { isDeload: true });
      expect(validate(goodDraft(), { previousWeeks: [deload, buildWeek("2026-11-29")] })).toEqual([]);

      const noBench = buildWeek(PREV, { bench: [] });
      const v = validate(goodDraft({ bench: [lift("bench", sets(220, 5))] }), { previousWeeks: [noBench, buildWeek("2026-11-29")] });
      expect(codes(v)).toEqual(["lift_jump"]);
    });
    it("uses the live version of each previous week and ignores older versions of the draft week", () => {
      const v1 = buildWeek(PREV, { bench: [lift("bench", sets(165, 5))] });
      const v2 = buildWeek(PREV, {}, { version: 2 });
      const staleDraftWeek = buildWeek(DRAFT, { bench: [lift("bench", sets(100, 5))] });
      expect(validate(goodDraft({ bench: [lift("bench", sets(215, 5))] }), { previousWeeks: [staleDraftWeek, v1, v2] })).toEqual([]);
    });
  });

  describe("lift_after_fail", () => {
    const review = failedReview("bench", sets(205, 5, 5, 5));
    it("flags a failed lift whose weight goes up", () => {
      const v = validate(goodDraft(), { lastReview: review });
      expect(codes(v)).toEqual(["lift_after_fail"]);
      expect(v[0].message).toBe("Bench failed last week at 205; this week's top set 210 must not go up (repeat 205).");
    });
    it("accepts repeating the weight", () => {
      expect(validate(goodDraft({ bench: [lift("bench", sets(205, 5, 5, 5))] }), { lastReview: review })).toEqual([]);
    });
    it("holds bodyweight pull-up reps after a failure", () => {
      const pullReview = failedReview("pullup", sets(null, 10, 8, 8));
      expect(codes(validate(goodDraft(), { lastReview: pullReview }))).toEqual(["lift_after_fail"]);
      expect(validate(goodDraft({ pullups: [lift("pullup", sets(null, 10, 8, 8))] }), { lastReview: pullReview })).toEqual([]);
    });
  });

  describe("pct_of_1rm", () => {
    it("flags planned weight above the % of the record 1RM", () => {
      const v = validate(goodDraft(), { records: [record("bench_1rm", 220)] });
      expect(v).toEqual([
        { code: "pct_of_1rm", date: DRAFT, message: "Bench 210 is 95.5% of the 220 1RM; max 92.5% (203.5) outside test days." },
      ]);
    });
    it("uses an estimated 1RM from logs", () => {
      const logs = [log("2026-12-06", [loggedLift("bench", sets(200, 5))])]; // est. 233.5 → cap 216
      expect(codes(validate(goodDraft({ bench: [lift("bench", sets(215, 5))] }), { records: [], logs }))).toEqual([]);
      expect(codes(validate(goodDraft({ bench: [lift("bench", sets(215, 5)), lift("bench", sets(217.5, 1))] }), { records: [], logs }))).toEqual([
        "lift_jump",
        "pct_of_1rm",
      ]);
    });
    it("is skipped when no 1RM is known", () => {
      expect(validate(goodDraft(), { records: [] })).toEqual([]);
    });
  });

  it("pullup_jump: flags total pull-up reps more than the cap over last week", () => {
    const v = validate(goodDraft({ pullups: [lift("pullup", sets(null, 12, 10, 10))] }));
    expect(v).toEqual([{ code: "pullup_jump", date: null, message: "Pull-ups total 32 reps is +6 over the week of 2026-12-06's 26; max +4." }]);
  });

  describe("long_run_jump", () => {
    it("flags a long run more than the % cap over last week", () => {
      const v = validate(goodDraft({ long: 10, tempo: 3 }));
      expect(v).toEqual([
        { code: "long_run_jump", date: "2026-12-19", message: "Long run 10 mi is +25% over the week of 2026-12-06's 8 mi; max +15% (9.2 mi)." },
      ]);
    });
    it("lets runs up to 3 mi grow freely", () => {
      const prev = buildWeek(PREV, { tempo: 1, long: 2 });
      expect(validate(goodDraft({ tempo: 1, long: 3 }), { previousWeeks: [prev] })).toEqual([]);
      expect(codes(validate(goodDraft({ tempo: 1, long: 3.5 }), { previousWeeks: [prev] }))).toEqual(["long_run_jump"]);
    });
  });

  describe("mileage_jump", () => {
    it("flags weekly miles more than the % cap over last week", () => {
      const v = validate(goodDraft({ tempo: 5, long: 9.2 }));
      expect(codes(v)).toEqual(["mileage_jump"]);
      expect(v[0].message).toBe("Weekly mileage 14.2 mi is +18.3% over the week of 2026-12-06's 12 mi; max +15% (13.8 mi).");
    });
    it("is ignored when last week was under 5 mi", () => {
      const prev = buildWeek(PREV, { tempo: 2, long: 2 });
      expect(validate(goodDraft({ tempo: 3, long: 3 }), { previousWeeks: [prev] })).toEqual([]);
    });
  });

  describe("deload_due", () => {
    const streak = (overrides: Partial<WeekPlan>[] = []) =>
      ["2026-12-06", "2026-11-29", "2026-11-22", "2026-11-15"].map((ws, i) => buildWeek(ws, {}, overrides[i] ?? {}));

    it("flags a fifth build week in a row", () => {
      const v = validate(goodDraft(), { previousWeeks: streak() });
      expect(codes(v)).toEqual(["deload_due"]);
      expect(v[0].message).toContain("4 build weeks in a row since the week of 2026-11-15");
    });
    it("accepts a draft that is the deload", () => {
      const deloadDraft = { ...buildWeek(DRAFT, { bench: [lift("bench", sets(165, 5))] }), isDeload: true };
      expect(codes(validate(deloadDraft, { previousWeeks: streak() }))).toEqual([]);
    });
    it("is satisfied by a recent deload, a gap, or a full week off", () => {
      expect(codes(validate(goodDraft(), { previousWeeks: streak([{}, {}, { isDeload: true }]) }))).toEqual([]);
      expect(codes(validate(goodDraft(), { previousWeeks: streak().filter((w) => w.weekStart !== "2026-11-29") }))).toEqual([]);
      const timeOff: TimeOff[] = [{ id: "t", start: "2026-11-22", end: "2026-11-28", kind: "holiday", note: null }];
      expect(codes(validate(goodDraft(), { previousWeeks: streak(), timeOff }))).toEqual([]);
    });
    it("needs deloadEveryWeeks - 1 weeks of history before it fires", () => {
      expect(codes(validate(goodDraft(), { previousWeeks: streak().slice(0, 3) }))).toEqual([]);
    });
  });

  it("time_off_conflict: flags non-rest sessions inside time off", () => {
    const timeOff: TimeOff[] = [{ id: "t", start: "2026-12-14", end: "2026-12-18", kind: "travel", note: null }];
    const v = validate(goodDraft(), { timeOff });
    expect(codes(v)).toEqual(["time_off_conflict", "time_off_conflict", "time_off_conflict"]);
    expect(v.map((x) => x.date)).toEqual(["2026-12-14", "2026-12-15", "2026-12-16"]);
    expect(v[0].message).toBe('"run" on 2026-12-14 falls in time off (travel, 2026-12-14 to 2026-12-18); make it Rest.');
  });

  describe("goal_test_short", () => {
    const squatGoal = (over: Partial<Goal> = {}) => goal({ kind: "lift_1rm", lift: "squat", target: 225, quarter: "2026-Q4", label: "Squat 1RM", ...over });
    const pullupGoal = goal({ kind: "pullup_reps", target: 12, unit: "reps", quarter: "2026-Q4", label: "Pull-ups" });
    const squatTest = (...weights: number[]) => lift("squat", weights.map((w) => ({ weightLb: w, reps: 1 })), true);

    it("rejects a goal lift test that tops out below the target", () => {
      const v = validate(goodDraft({ extra: [squatTest(165, 180, 190)] }), { goals: [squatGoal()] });
      expect(codes(v)).toEqual(["goal_test_short"]);
      expect(v[0]).toMatchObject({ date: DRAFT, message: expect.stringContaining("tops out at 190, below the 225 goal") });
    });

    it("rejects a short pull-up test", () => {
      const v = validate(goodDraft({ pullups: [lift("pullup", sets(null, 10), true)] }), { goals: [pullupGoal] });
      expect(codes(v)).toEqual(["goal_test_short"]);
    });

    it("accepts tests that reach the target, and ignores other quarters, inactive goals and non-tests", () => {
      expect(validate(goodDraft({ extra: [squatTest(205, 215, 225)] }), { goals: [squatGoal()] })).toEqual([]);
      const short = goodDraft({ extra: [squatTest(190)] });
      expect(validate(short, { goals: [squatGoal({ quarter: "2027-Q1" })] })).toEqual([]);
      expect(validate(short, { goals: [squatGoal({ status: "dropped" })] })).toEqual([]);
      expect(validate(goodDraft(), { goals: [squatGoal(), pullupGoal] })).toEqual([]);
    });
  });
});
