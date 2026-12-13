import { describe, expect, it } from "vitest";
import type { Goal, PersonalRecord, SessionLog, TimeOff, WeightEntry } from "@/domain/types";
import { quarterWeeks, weekNumberInQuarter } from "@/lib/dates";
import { assessGoals, trainingWeeksRemaining } from "./index";
import { G, goal, log, loggedLift, loggedRun, record, sets } from "./test-fixtures";

const JAN2 = "2027-01-02"; // Saturday before Q1 week 1

function assess(goals: Goal[], opts: { records?: PersonalRecord[]; logs?: SessionLog[]; weights?: WeightEntry[]; timeOff?: TimeOff[]; today?: string } = {}) {
  return assessGoals({
    goals,
    records: opts.records ?? [],
    logs: opts.logs ?? [],
    weights: opts.weights ?? [],
    timeOff: opts.timeOff ?? [],
    guardrails: G,
    today: opts.today ?? JAN2,
  });
}

const off = (start: string, end: string): TimeOff => ({ id: start, start, end, kind: "travel", note: null });

describe("Q1 2027 week math", () => {
  it("has 13 training weeks starting Sun Jan 3", () => {
    const weeks = quarterWeeks("2027-Q1");
    expect(weeks).toHaveLength(13);
    expect(weeks[0]).toBe("2027-01-03");
    expect(weeks[12]).toBe("2027-03-28");
    expect(weekNumberInQuarter("2027-01-03")).toBe(1);
  });

  it("counts remaining weeks minus expected deloads and full time-off weeks", () => {
    expect(trainingWeeksRemaining("2027-Q1", JAN2, [], 0)).toBe(13);
    expect(trainingWeeksRemaining("2027-Q1", JAN2, [], 5)).toBe(11); // 13 - floor(13/5)
    expect(trainingWeeksRemaining("2027-Q1", JAN2, [off("2027-01-03", "2027-01-09")], 5)).toBe(10); // 12 - 2
    expect(trainingWeeksRemaining("2027-Q1", JAN2, [off("2027-01-04", "2027-01-09")], 5)).toBe(11); // partial week counts
    expect(trainingWeeksRemaining("2027-Q1", JAN2, [off("2027-01-03", "2027-01-05"), off("2027-01-06", "2027-01-09")], 0)).toBe(12);
  });

  it("counts ramp-in weeks before the quarter and none after it ends", () => {
    expect(trainingWeeksRemaining("2027-Q1", "2026-12-12", [], 5)).toBe(13); // 16 weeks - 3 deloads
    expect(trainingWeeksRemaining("2027-Q1", "2027-01-05", [], 0)).toBe(12); // the current week is not remaining
    expect(trainingWeeksRemaining("2026-Q4", "2026-12-27", [], 5)).toBe(0);
  });
});

describe("assessGoals", () => {
  const bench = (target: number) => goal({ kind: "lift_1rm", lift: "bench", target, label: "Bench 1RM" });

  it("is on track when the required gain fits the guardrails", () => {
    const [a] = assess([bench(235)], { records: [record("bench_1rm", 225)], logs: [log("2026-12-19", [loggedLift("bench", sets(185, 5))])] });
    expect(a).toMatchObject({
      current: 225,
      trainingWeeksRemaining: 11,
      requiredWeeklyChange: 0.91,
      maxSafeWeeklyChange: 5, // 0.5 × the +10 lb/week bench cap
      status: "on_track",
      explanation: "Needs +0.9 lb/week over 11 weeks; safe max is +5.",
    });
  });

  it("is at risk when the required gain beats the safe max", () => {
    const [a] = assess([bench(300)], { records: [record("bench_1rm", 225)] });
    expect(a.status).toBe("at_risk");
    expect(a.requiredWeeklyChange).toBeCloseTo(6.82, 2);
    expect(a.explanation).toBe("Needs +6.8 lb/week over 11 weeks; safe max is +5.");
  });

  it("uses an estimated 1RM from logs when it beats the record, and marks achieved", () => {
    const [a] = assess([bench(235)], { records: [record("bench_1rm", 225)], logs: [log("2026-12-19", [loggedLift("bench", sets(215, 3))])] });
    expect(a.current).toBe(236.5);
    expect(a.status).toBe("achieved");
  });

  it("ignores records and logs dated after today", () => {
    const [a] = assess([bench(235)], { records: [record("bench_1rm", 225), record("bench_1rm", 240, "2027-01-31")] });
    expect(a.current).toBe(225);
  });

  it("reports no_data without a current value", () => {
    const [a] = assess([goal({ kind: "lift_1rm", lift: "squat", target: 315 })]);
    expect(a).toMatchObject({ current: null, status: "no_data", requiredWeeklyChange: null, maxSafeWeeklyChange: null });
  });

  it("is at risk with no training weeks left", () => {
    const [a] = assess([{ ...bench(235), quarter: "2026-Q4" }], { records: [record("bench_1rm", 225)], today: "2026-12-27" });
    expect(a).toMatchObject({ trainingWeeksRemaining: 0, requiredWeeklyChange: null, status: "at_risk" });
  });

  it("takes pull-up max from records and bodyweight sets only", () => {
    const [a] = assess([goal({ kind: "pullup_reps", target: 15, unit: "reps" })], {
      records: [record("pullup_max_reps", 8)],
      logs: [log("2026-12-19", [loggedLift("pullup", [...sets(null, 10, 8), ...sets(25, 12)])])],
    });
    expect(a.current).toBe(10);
    expect(a.maxSafeWeeklyChange).toBe(0.5);
    expect(a.status).toBe("on_track"); // 5 reps over 11 weeks = 0.45/week
  });

  it("takes longest run from records and logs; safe max scales with it", () => {
    const [a] = assess([goal({ kind: "run_distance", target: 13.1, unit: "mi" })], {
      records: [record("longest_run_mi", 10)],
      logs: [log("2026-12-19", [loggedRun(11)])],
    });
    expect(a.current).toBe(11);
    expect(a.maxSafeWeeklyChange).toBeCloseTo(1.65, 2);
    expect(a.status).toBe("on_track");
  });

  it("averages weekly mileage over the last 3 full weeks", () => {
    const logs = [
      log("2026-11-30", [loggedRun(20)]), // before the window
      log("2026-12-07", [loggedRun(4)]),
      log("2026-12-12", [loggedRun(8)]),
      log("2026-12-14", [loggedRun(4)]),
      log("2026-12-19", [loggedRun(9)]),
      log("2026-12-26", [loggedRun(10)]),
      log("2026-12-28", [loggedRun(6)]), // current week
    ];
    const [a] = assess([goal({ kind: "weekly_mileage", target: 25, unit: "mi_per_week" })], { logs });
    expect(a.current).toBe(11.7); // 35 / 3
    expect(a.maxSafeWeeklyChange).toBeCloseTo(1.76, 2); // 15% of 11.7
    expect(a.status).toBe("on_track"); // 13.3 mi over 11 weeks = 1.21/week
  });

  it("assesses race time and pace from the matching race record", () => {
    const records = [record("race_half_sec", 6600)]; // 1:50:00
    const half = { raceDistanceMi: 13.1, direction: "down" as const };
    const [time, pace, paceEasy, odd] = assess(
      [
        goal({ kind: "race_time", target: 6300, unit: "sec", ...half }),
        goal({ kind: "pace", target: 480, unit: "sec_per_mi", ...half }),
        goal({ kind: "pace", target: 490, unit: "sec_per_mi", ...half }),
        goal({ kind: "race_time", target: 3000, unit: "sec", raceDistanceMi: 8, direction: "down" }),
      ],
      { records },
    );
    expect(time.current).toBe(6600);
    expect(time.maxSafeWeeklyChange).toBeCloseTo(-26.2, 2);
    expect(time.requiredWeeklyChange).toBeCloseTo(-27.27, 2);
    expect(time.status).toBe("at_risk");
    expect(pace.current).toBe(503.5);
    expect(pace.status).toBe("at_risk"); // -2.14 s/mi/week vs -2
    expect(paceEasy.status).toBe("on_track");
    expect(paceEasy.explanation).toBe("Needs -1.2 s/mi/week over 11 weeks; safe max is -2.");
    expect(odd.status).toBe("no_data");
  });

  it("uses the latest weekly average for bodyweight", () => {
    const weights: WeightEntry[] = [
      { id: "a", date: "2026-12-19", weightLb: 185 },
      { id: "b", date: "2026-12-28", weightLb: 183 },
      { id: "c", date: "2026-12-31", weightLb: 182 },
    ];
    const [a] = assess([goal({ kind: "bodyweight", target: 175, direction: "down" })], { weights });
    expect(a.current).toBe(182.5);
    expect(a.maxSafeWeeklyChange).toBe(-1);
    expect(a.status).toBe("on_track");
  });
});

describe("projectedAttemptWeek", () => {
  const DEC13 = "2026-12-13";
  const squat = (target: number, quarter = "2027-Q1") => goal({ kind: "lift_1rm", lift: "squat", target, quarter, label: "Squat 1RM" });
  const projected = (g: Goal, timeOff: TimeOff[] = []) =>
    assess([g], { records: [record("squat_1rm", 215)], timeOff, today: DEC13 })[0].projectedAttemptWeek;

  it("walks the training weeks the safe rate needs (squat +7.5/wk)", () => {
    expect(projected(squat(225, "2026-Q4"))).toBe("2026-12-27"); // 2 weeks
    expect(projected(squat(245))).toBe("2027-01-10"); // 4 weeks: Dec 20, 27, Jan 3, 10
  });

  it("skips weeks fully off and counts a deload every 5 weeks", () => {
    expect(projected(squat(245), [off("2026-12-20", "2026-12-26")])).toBe("2027-01-17");
    expect(projected(squat(252.5))).toBe("2027-01-24"); // 5 training weeks need 6 weeks with one deload
    expect(projected(squat(252.5), [off("2026-12-20", "2026-12-26")])).toBe("2027-01-31");
  });

  it("stays within the goal's quarter", () => {
    expect(projected(squat(400))).toBe("2027-03-28");
    expect(projected(squat(222))).toBe("2027-01-03"); // ready in December, attempted in Q1
  });

  it("is the current week once achieved and null without data", () => {
    expect(projected(squat(205))).toBe("2026-12-13");
    expect(assess([squat(245)], { today: DEC13 })[0].projectedAttemptWeek).toBeNull();
  });
});
