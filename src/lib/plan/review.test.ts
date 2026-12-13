import { describe, expect, it } from "vitest";
import type { LoggedItem, WeekReview } from "@/domain/types";
import { reviewWeek } from "./index";
import { accessory, lift, log, loggedLift, loggedRun, run, sets, week } from "./test-fixtures";

const WEEK = "2026-12-07"; // Mon
const TODAY = "2026-12-11"; // Fri

function plan() {
  const p = week(WEEK, {
    0: { kind: "strength", items: [lift("bench", sets(205, 5, 5, 5)), accessory("Tricep pushdown")] },
    1: { kind: "run", items: [run(4, "tempo")] },
    2: { kind: "strength", items: [lift("pullup", sets(null, 10, 8, 8))] },
    3: { kind: "strength", items: [lift("squat", sets(275, 5, 5))] },
    4: { kind: "strength", items: [lift("ohp", sets(115, 5))] },
    5: { kind: "other" },
    6: { kind: "run", items: [run(8)] },
  });
  p.sessions[5].status = "skipped";
  return p;
}

const doneAccessory: LoggedItem = { type: "accessory", exercise: "Triceps pushdowns", done: true, detail: null };

function statusOf(review: WeekReview, idx: number) {
  return review.sessions[idx].status;
}

describe("reviewWeek", () => {
  it("marks a fully logged session done, matched by plannedSessionId", () => {
    const p = plan();
    const r = reviewWeek({
      plan: p,
      logs: [log("2026-12-07", [loggedLift("bench", sets(205, 5, 5, 5)), doneAccessory], p.sessions[0].id)],
      today: TODAY,
      previousReview: null,
    });
    expect(statusOf(r, 0)).toBe("done");
    expect(r.sessions[0].failedMovements).toEqual([]);
    expect(r.sessions[0].logId).not.toBeNull();
  });

  it("flags a lift that fell short of planned reps as failed and partial", () => {
    const p = plan();
    const actual = sets(205, 5, 5, 4);
    const r = reviewWeek({
      plan: p,
      logs: [log("2026-12-07", [loggedLift("bench", actual), doneAccessory], p.sessions[0].id)],
      today: TODAY,
      previousReview: null,
    });
    expect(statusOf(r, 0)).toBe("partial");
    expect(r.sessions[0].failedMovements).toEqual([{ movement: "bench", planned: sets(205, 5, 5, 5), actual }]);
  });

  it("counts heavier sets toward planned sets and lighter sets against them", () => {
    const p = plan();
    const heavier = reviewWeek({
      plan: p,
      logs: [log("2026-12-07", [loggedLift("bench", [...sets(210, 5, 5), ...sets(205, 6)]), doneAccessory], p.sessions[0].id)],
      today: TODAY,
      previousReview: null,
    });
    expect(statusOf(heavier, 0)).toBe("done");
    const lighter = reviewWeek({
      plan: p,
      logs: [log("2026-12-07", [loggedLift("bench", [...sets(205, 5, 5), ...sets(195, 8)]), doneAccessory], p.sessions[0].id)],
      today: TODAY,
      previousReview: null,
    });
    expect(lighter.sessions[0].failedMovements.map((f) => f.movement)).toEqual(["bench"]);
  });

  it("is partial but not failed when a planned item was skipped", () => {
    const p = plan();
    const noAccessory = reviewWeek({
      plan: p,
      logs: [log("2026-12-07", [loggedLift("bench", sets(205, 5, 5, 5))], p.sessions[0].id)],
      today: TODAY,
      previousReview: null,
    });
    expect(statusOf(noAccessory, 0)).toBe("partial");
    expect(noAccessory.sessions[0].failedMovements).toEqual([]);

    const noPullups = reviewWeek({
      plan: p,
      logs: [log("2026-12-09", [{ type: "accessory", exercise: "Curls", done: true, detail: null }], p.sessions[2].id)],
      today: TODAY,
      previousReview: null,
    });
    expect(statusOf(noPullups, 2)).toBe("partial");
    expect(noPullups.sessions[2].failedMovements).toEqual([]);
  });

  it("matches an unlinked log by date and compatible kind", () => {
    const p = plan();
    const r = reviewWeek({ plan: p, logs: [log("2026-12-08", [loggedRun(4.1)])], today: TODAY, previousReview: null });
    expect(statusOf(r, 1)).toBe("done");

    const wrongKind = reviewWeek({
      plan: p,
      logs: [log("2026-12-08", [loggedLift("bench", sets(205, 5))])],
      today: TODAY,
      previousReview: null,
    });
    expect(statusOf(wrongKind, 1)).toBe("missed");
  });

  it("is partial when a run falls well short of the planned distance", () => {
    const p = plan();
    const r = reviewWeek({ plan: p, logs: [log("2026-12-08", [loggedRun(3)])], today: TODAY, previousReview: null });
    expect(statusOf(r, 1)).toBe("partial");
  });

  it("detects missed sessions and leaves today and the future planned", () => {
    const p = plan();
    const r = reviewWeek({ plan: p, logs: [], today: TODAY, previousReview: null });
    expect(r.sessions.map((s) => s.status)).toEqual(["missed", "missed", "missed", "missed", "planned", "skipped", "planned"]);
    expect(r.missedSessionIds).toEqual(p.sessions.slice(0, 4).map((s) => s.id));
  });

  it("never marks rest days missed", () => {
    const p = week(WEEK, { 0: { kind: "strength", items: [lift("bench", sets(205, 5))] } });
    const r = reviewWeek({ plan: p, logs: [], today: "2026-12-14", previousReview: null });
    expect(r.missedSessionIds).toEqual([p.sessions[0].id]);
    expect(r.sessions.slice(1).every((s) => s.status === "done")).toBe(true);
  });

  it("reports movements failed this week and the week before as repeated failures", () => {
    const p = plan();
    const logs = [
      log("2026-12-07", [loggedLift("bench", sets(205, 5, 4, 4)), doneAccessory], p.sessions[0].id),
      log("2026-12-09", [loggedLift("pullup", sets(null, 10, 7, 6))], p.sessions[2].id),
    ];
    const first = reviewWeek({ plan: p, logs, today: TODAY, previousReview: null });
    expect(first.repeatedFailures).toEqual([]);

    const previousReview: WeekReview = {
      weekStart: "2026-11-30",
      missedSessionIds: [],
      repeatedFailures: [],
      sessions: [
        {
          plannedSessionId: "old",
          date: "2026-11-30",
          title: "Chest + Tri",
          status: "partial",
          logId: "x",
          failedMovements: [{ movement: "bench", planned: sets(205, 5), actual: sets(205, 3) }],
        },
      ],
    };
    const second = reviewWeek({ plan: p, logs, today: TODAY, previousReview });
    expect(second.repeatedFailures).toEqual(["bench"]);
  });
});
