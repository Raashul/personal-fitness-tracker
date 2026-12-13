// Real Proposal objects for the fake coach to return. Built from the seeded data in ./data.
import type { GoalDraft, IsoDate, Proposal } from "@/domain/types";
import { weekStartOf } from "@/lib/dates";
import { goalQuarter, swapDays, TODAY_TITLE } from "./data";

/** Today's Bench Day, done as planned (3 × 5 @ 185). The server fills plannedSessionId and rawText. */
export function logTodaysBench(today: IsoDate): Proposal {
  return {
    type: "log_session",
    log: {
      date: today,
      plannedSessionId: null,
      title: TODAY_TITLE,
      items: [{ type: "strength", exercise: "Bench press", movement: "bench", sets: [1, 2, 3].map(() => ({ weightLb: 185, reps: 5 })) }],
      notes: "felt smooth",
      rawText: "",
    },
  };
}

export function logWeight(date: IsoDate, weightLb: number): Proposal {
  return { type: "log_weight", entry: { date, weightLb } };
}

export const SWAP_CONCERN = "Heads-up: that puts two hard days back to back.";

/** Swap the two seeded days from swapDays(). `before` is filled in by the server from the live plan. */
export function swapWeekDays(today: IsoDate): Proposal {
  const [a, b] = swapDays(today);
  return {
    type: "change_week",
    weekStart: weekStartOf(today),
    changes: [
      { date: a.date, before: null, after: { ...b, date: a.date } },
      { date: b.date, before: null, after: { ...a, date: b.date } },
    ],
    concern: SWAP_CONCERN,
  };
}

export function addPullupGoal(today: IsoDate): Proposal {
  const goal: GoalDraft = {
    quarter: goalQuarter(today),
    kind: "pullup_reps",
    label: "Pull-ups",
    lift: null,
    raceDistanceMi: null,
    baseline: 8,
    target: 12,
    unit: "reps",
    direction: "up",
  };
  return { type: "change_goals", changes: [{ op: "add", goalId: null, goal, reason: "add a goal: 12 pull-ups" }] };
}
