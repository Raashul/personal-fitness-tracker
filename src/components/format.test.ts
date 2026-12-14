import { describe, expect, it } from "vitest";
import type { LoggedItem, PlannedItem } from "@/domain/types";
import {
  dayStatus,
  describeGoalChange,
  findShortfall,
  formatDay,
  formatDuration,
  formatGoalValue,
  formatLoggedItem,
  formatLoggedSets,
  formatPace,
  formatPlannedItem,
  formatSets,
  formatVsUsual,
  formatWeekRange,
  goalProgress,
  quarterChip,
  restTitle,
  sessionHeadline,
  timeOffOn,
  weeklySeries,
} from "./format";

const sets = (weightLb: number | null, ...reps: number[]) => reps.map((r) => ({ weightLb, reps: r }));

describe("formatSets", () => {
  it("compacts equal sets", () => {
    expect(formatSets(sets(205, 5, 5, 5))).toBe("205 × 5 × 3");
  });
  it("lists varied reps at one weight", () => {
    expect(formatSets(sets(205, 5, 5, 4))).toBe("205 × 5, 5, 4");
  });
  it("lists bodyweight reps without a weight", () => {
    expect(formatSets(sets(null, 11, 10, 9, 8, 8))).toBe("11, 10, 9, 8, 8");
    expect(formatSets(sets(null, 8, 8, 8))).toBe("8 × 3");
  });
  it("groups mixed weights", () => {
    expect(formatSets([...sets(185, 5), ...sets(205, 3, 3)])).toBe("185 × 5 / 205 × 3 × 2");
  });
  it("single set", () => {
    expect(formatSets(sets(245, 1))).toBe("245 × 1");
  });
});

describe("formatLoggedSets", () => {
  it("lists every set", () => {
    expect(formatLoggedSets(sets(205, 5, 5, 5))).toBe("205 × 5, 5, 5");
  });
});

describe("time formatting", () => {
  it("pace", () => {
    expect(formatPace(485)).toBe("8:05");
    expect(formatPace(600)).toBe("10:00");
  });
  it("duration", () => {
    expect(formatDuration(1930)).toBe("32:10");
    expect(formatDuration(6300)).toBe("1:45:00");
  });
  it("goal values by unit", () => {
    expect(formatGoalValue(235, "lb")).toBe("235 lb");
    expect(formatGoalValue(6300, "sec")).toBe("1:45:00");
    expect(formatGoalValue(485, "sec_per_mi")).toBe("8:05/mi");
    expect(formatGoalValue(13.1, "mi")).toBe("13.1 mi");
    expect(formatGoalValue(10, "reps")).toBe("10 reps");
  });
});

describe("formatPlannedItem", () => {
  it("run with structure", () => {
    const run: PlannedItem = {
      type: "run",
      runType: "tempo",
      distanceMi: 4,
      paceSecPerMi: null,
      structure: "2 @ 8:05/mi",
    };
    expect(formatPlannedItem(run)).toEqual({ label: "Run · Tempo", detail: "4 mi · 2 @ 8:05/mi" });
  });
  it("run with pace range", () => {
    const run: PlannedItem = {
      type: "run",
      runType: "long",
      distanceMi: 8,
      paceSecPerMi: { min: 540, max: 570 },
      structure: null,
    };
    expect(formatPlannedItem(run).detail).toBe("8 mi @ 9:00–9:30/mi");
  });
  it("accessory uses prescription", () => {
    expect(
      formatPlannedItem({ type: "accessory", exercise: "Dips", prescription: "3 × 12" }).detail,
    ).toBe("3 × 12");
  });
  it("logged run shows pace", () => {
    const run: LoggedItem = { type: "run", runType: "easy", distanceMi: 4, durationSec: 1940, detail: null };
    expect(formatLoggedItem(run).detail).toBe("4 mi · 32:20 · 8:05/mi");
  });
});

describe("findShortfall", () => {
  const planned: PlannedItem[] = [
    { type: "strength", exercise: "Bench press", movement: "bench", sets: sets(205, 5, 5, 5), isTest: false },
  ];
  it("flags short sets at the planned weight", () => {
    const item: LoggedItem = { type: "strength", exercise: "Bench", movement: "bench", sets: sets(205, 5, 5, 4) };
    expect(findShortfall(planned, item)).toEqual({ shortSets: [2], missingSets: 0 });
  });
  it("counts missing sets", () => {
    const item: LoggedItem = { type: "strength", exercise: "Bench", movement: "bench", sets: sets(205, 5, 5) };
    expect(findShortfall(planned, item)).toEqual({ shortSets: [], missingSets: 1 });
  });
  it("ignores fewer reps at a heavier weight", () => {
    const item: LoggedItem = { type: "strength", exercise: "Bench", movement: "bench", sets: sets(215, 5, 5, 4) };
    expect(findShortfall(planned, item)).toBeNull();
  });
  it("returns null when met or unplanned", () => {
    const item: LoggedItem = { type: "strength", exercise: "Bench", movement: "bench", sets: sets(205, 5, 5, 5) };
    expect(findShortfall(planned, item)).toBeNull();
    expect(findShortfall(null, item)).toBeNull();
  });
  it("matches by exercise name when no movement", () => {
    const p: PlannedItem[] = [
      { type: "strength", exercise: "Incline DB press", movement: null, sets: sets(60, 10, 10), isTest: false },
    ];
    const item: LoggedItem = { type: "strength", exercise: "incline db press", movement: null, sets: sets(60, 10, 8) };
    expect(findShortfall(p, item)?.shortSets).toEqual([1]);
  });
});

describe("dates", () => {
  it("formats days", () => {
    expect(formatDay("2026-12-14")).toBe("Mon, Dec 14");
    expect(formatWeekRange("2026-12-14", "2026-12-20")).toBe("Dec 14 – 20");
    expect(formatWeekRange("2026-12-28", "2027-01-03")).toBe("Dec 28 – Jan 3");
  });
  it("quarter chip", () => {
    expect(quarterChip("2027-01-20")).toBe("Q1 · Week 3 of 13");
    expect(quarterChip("2027-01-04")).toBe("Q1 · Week 1 of 13");
  });
});

describe("dayStatus", () => {
  const base = { kind: "strength" as const, today: "2026-12-16", hasShortfall: false };
  it("derives from date when still planned", () => {
    expect(dayStatus({ ...base, status: "planned", date: "2026-12-15" })).toBe("missed");
    expect(dayStatus({ ...base, status: "planned", date: "2026-12-16" })).toBe("today");
    expect(dayStatus({ ...base, status: "planned", date: "2026-12-17" })).toBe("planned");
  });
  it("done with shortfall is short", () => {
    expect(dayStatus({ ...base, status: "done", date: "2026-12-15", hasShortfall: true })).toBe("short");
    expect(dayStatus({ ...base, status: "partial", date: "2026-12-15" })).toBe("short");
    expect(dayStatus({ ...base, status: "done", date: "2026-12-15" })).toBe("done");
  });
  it("past rest days are rest, not missed", () => {
    expect(dayStatus({ ...base, kind: "rest", status: "planned", date: "2026-12-15" })).toBe("rest");
  });
});

describe("goalProgress", () => {
  it("up goals", () => {
    expect(goalProgress(205, 235, 220)).toBeCloseTo(0.5);
    expect(goalProgress(205, 235, 250)).toBe(1);
    expect(goalProgress(205, 235, null)).toBe(0);
  });
  it("down goals", () => {
    expect(goalProgress(6600, 6300, 6450)).toBeCloseTo(0.5);
    expect(goalProgress(190, 180, 195)).toBe(0);
  });
  it("is 0 when the baseline is unknown", () => {
    expect(goalProgress(null, 200, 195)).toBe(0);
  });
});

describe("weeklySeries", () => {
  const weeks = ["2026-12-06", "2026-12-13"];
  const entries = [
    { date: "2026-12-07", v: 3 },
    { date: "2026-12-09", v: 5 },
    { date: "2026-12-14", v: 4 },
  ];
  it("max per week", () => {
    expect(weeklySeries(entries, weeks, (e) => e.v, "max").map((p) => p.value)).toEqual([5, 4]);
  });
  it("sum per week, null for empty weeks", () => {
    expect(weeklySeries(entries, [...weeks, "2026-12-20"], (e) => e.v, "sum").map((p) => p.value)).toEqual([
      8,
      4,
      null,
    ]);
  });
});

describe("describeGoalChange", () => {
  const draft = {
    quarter: "2027-Q1",
    kind: "lift_1rm" as const,
    label: "Bench 1RM",
    lift: "bench" as const,
    raceDistanceMi: null,
    baseline: 205,
    target: 235,
    unit: "lb" as const,
    direction: "up" as const,
  };
  it("update shows old → new", () => {
    expect(describeGoalChange({ op: "update", before: draft, after: { ...draft, target: 225 } })).toBe(
      "Bench 1RM: 235 lb → 225 lb",
    );
  });
  it("add and drop", () => {
    expect(describeGoalChange({ op: "add", before: null, after: draft })).toBe("Added Bench 1RM: 235 lb");
    expect(describeGoalChange({ op: "drop", before: draft, after: null })).toBe("Dropped Bench 1RM");
  });
});

describe("week rows", () => {
  it("leads a day with its first item's number", () => {
    const bench: PlannedItem = { type: "strength", exercise: "Bench", movement: "bench", sets: [1, 2, 3].map(() => ({ weightLb: 190, reps: 5 })), isTest: false };
    const longRun: PlannedItem = { type: "run", runType: "long", distanceMi: 8, paceSecPerMi: null, structure: "all easy" };
    expect(sessionHeadline([bench, longRun])).toBe("190 × 5 × 3");
    expect(sessionHeadline([longRun])).toBe("8 mi");
    expect(sessionHeadline([{ type: "accessory", exercise: "Rows", prescription: "3 × 10" }])).toBe("3 × 10");
    expect(sessionHeadline([])).toBeNull();
    const ramp: PlannedItem = { type: "strength", exercise: "Squat", movement: "squat", sets: [...sets(135, 3), ...sets(155, 2), ...sets(185, 1)], isTest: true };
    expect(sessionHeadline([ramp])).toBe("top 185 × 1");
  });

  it("signs the load against the usual", () => {
    expect(formatVsUsual(16)).toBe("+16%");
    expect(formatVsUsual(-36)).toBe("−36%");
    expect(formatVsUsual(0)).toBe("0%");
    expect(formatVsUsual(null)).toBe("—");
  });
});

describe("rest day titles", () => {
  const trip = { id: "t1", start: "2026-12-16", end: "2026-12-18", kind: "travel" as const, note: "Pokhara" };
  const sick = { id: "t2", start: "2026-12-20", end: "2026-12-20", kind: "sick" as const, note: null };

  it("names a day in time off by its reason", () => {
    expect(restTitle({ title: "Rest" }, timeOffOn("2026-12-16", [trip, sick]))).toBe("Travel");
    expect(restTitle({ title: "Rest" }, timeOffOn("2026-12-18", [trip, sick]))).toBe("Travel");
    expect(restTitle({ title: "Rest" }, timeOffOn("2026-12-20", [trip, sick]))).toBe("Sick");
  });

  it("keeps Rest outside time off", () => {
    expect(timeOffOn("2026-12-19", [trip, sick])).toBeNull();
    expect(restTitle({ title: "Rest" }, null)).toBe("Rest");
  });
});
