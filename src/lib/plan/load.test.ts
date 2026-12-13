import { describe, expect, it } from "vitest";
import { isHeavyWeek, loadVsUsual, weekLoad, type WeekLoad } from "./load";
import { accessory, lift, run, sets, week } from "./test-fixtures";

const load = (runMi: number, hardSets: number): WeekLoad => ({ runMi, longRunMi: 0, liftSessions: 0, hardSets });

describe("weekLoad", () => {
  it("sums run miles, takes the longest run, counts lift sessions and non-test strength sets", () => {
    const plan = week("2026-12-13", {
      0: { kind: "run", items: [run(8)] },
      1: { kind: "strength", items: [lift("bench", sets(190, 5, 5, 5)), accessory("Dips")] },
      2: { kind: "run", items: [run(5, "tempo")] },
      3: { kind: "strength", items: [lift("squat", sets(300, 1), true), lift("pullup", sets(null, 8, 8, 8, 8))] },
      4: { kind: "other", items: [lift("deadlift", sets(315, 5, 5))] },
    });
    expect(weekLoad(plan.sessions)).toEqual({ runMi: 13, longRunMi: 8, liftSessions: 2, hardSets: 9 });
  });

  it("is all zeros for a rest week", () => {
    expect(weekLoad(week("2026-12-13", {}).sessions)).toEqual({ runMi: 0, longRunMi: 0, liftSessions: 0, hardSets: 0 });
  });
});

describe("loadVsUsual", () => {
  it("averages the miles and sets ratios against the baseline mean", () => {
    // usual = 10 mi, 40 sets; ratios 1.2 and 1.1 → +15%
    expect(loadVsUsual(load(12, 44), [load(8, 30), load(12, 50)])).toBe(15);
  });

  it("goes negative for a lighter week", () => {
    expect(loadVsUsual(load(5, 20), [load(10, 40)])).toBe(-50);
  });

  it("leaves out a metric the baseline never had", () => {
    expect(loadVsUsual(load(9, 30), [load(0, 25), load(0, 25)])).toBe(20);
  });

  it("ignores baseline weeks with no training", () => {
    expect(loadVsUsual(load(11, 17), [load(0, 0), load(11, 17)])).toBe(0);
  });

  it("is null for a week with no training", () => {
    expect(loadVsUsual(load(0, 0), [load(10, 40)])).toBeNull();
  });

  it("is null with no baseline weeks or no baseline load", () => {
    expect(loadVsUsual(load(10, 40), [])).toBeNull();
    expect(loadVsUsual(load(10, 40), [load(0, 0)])).toBeNull();
  });
});

describe("isHeavyWeek", () => {
  it("is heavy from +10%", () => {
    expect(isHeavyWeek(10)).toBe(true);
    expect(isHeavyWeek(9)).toBe(false);
    expect(isHeavyWeek(null)).toBe(false);
  });
});
