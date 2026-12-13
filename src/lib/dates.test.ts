import { describe, expect, it } from "vitest";
import { quarterWeeks, trainingQuarterOf, weekDates, weekNumberInQuarter, weekStartOf } from "./dates";

describe("training weeks run Sunday to Saturday", () => {
  it("a Sunday starts a fresh week", () => {
    expect(weekStartOf("2026-12-13")).toBe("2026-12-13");
    expect(weekDates("2026-12-13").at(-1)).toBe("2026-12-19");
  });

  it("Saturday is the last day of the week that began the Sunday before", () => {
    expect(weekStartOf("2026-12-19")).toBe("2026-12-13");
    expect(weekStartOf("2026-12-12")).toBe("2026-12-06");
  });

  it("a week belongs to the quarter containing its Sunday", () => {
    expect(trainingQuarterOf("2026-12-27")).toBe("2026-Q4");
    expect(quarterWeeks("2027-Q1")[0]).toBe("2027-01-03");
    expect(quarterWeeks("2027-Q1")).toHaveLength(13);
    expect(weekNumberInQuarter("2027-01-05")).toBe(1);
  });
});
