import { describe, expect, it } from "vitest";
import { best1RMFromSets, estimate1RM } from "./index";
import { sets } from "./test-fixtures";

describe("estimate1RM", () => {
  it("returns the weight for a single", () => {
    expect(estimate1RM(225, 1)).toBe(225);
  });
  it("uses Epley rounded to 0.5 lb", () => {
    expect(estimate1RM(200, 5)).toBe(233.5); // 233.33
    expect(estimate1RM(185, 8)).toBe(234.5); // 234.33
    expect(estimate1RM(100, 3)).toBe(110);
  });
});

describe("best1RMFromSets", () => {
  it("takes the best set and ignores bodyweight sets", () => {
    expect(best1RMFromSets([...sets(null, 20), ...sets(200, 5), ...sets(225, 1)])).toBe(233.5);
  });
  it("is null with no weighted sets", () => {
    expect(best1RMFromSets(sets(null, 10, 8))).toBeNull();
    expect(best1RMFromSets([])).toBeNull();
  });
});
