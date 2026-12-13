// The seeded world, as plain data. The seed script writes it; specs read it to know what to expect.
// Everything is relative to "today" in Asia/Kathmandu, so the suite works on any date.
import type { GoalDraft, IsoDate, PersonalRecordDraft, PlannedSessionDraft, QuarterId, SessionLogDraft } from "@/domain/types";
import { addDays, quarterOf, today as todayIn, weekDates, weekdayOf, weekStartOf } from "@/lib/dates";
import { TIMEZONE } from "./env";

export const TODAY_TITLE = "Bench Day";
export const LAST_WEEK_SUMMARY = "E2E last week: steady volume.";
export const THIS_WEEK_SUMMARY = "E2E this week: seeded plan.";
export const NEXT_WEEK_SUMMARY = "E2E next week: longer long run.";

export function e2eToday(now: Date = new Date()): IsoDate {
  return todayIn(TIMEZONE, now);
}

const bench = (weightLb: number) => ({
  type: "strength" as const,
  exercise: "Bench press",
  movement: "bench" as const,
  sets: [1, 2, 3].map(() => ({ weightLb, reps: 5 })),
  isTest: false,
});

/** The default split, one session per ISO weekday (index 0 = Mon). */
const SPLIT: Array<Omit<PlannedSessionDraft, "date">> = [
  { kind: "strength", title: "Chest + Tri", items: [bench(180)], note: null, critical: false },
  {
    kind: "run",
    title: "Run · Quality",
    items: [{ type: "run", runType: "tempo", distanceMi: 4, paceSecPerMi: null, structure: null }],
    note: null,
    critical: false,
  },
  { kind: "strength", title: "Back + Bi", items: [{ type: "accessory", exercise: "Rows", prescription: "3 × 10" }], note: null, critical: false },
  { kind: "strength", title: "Legs", items: [{ type: "accessory", exercise: "Leg press", prescription: "3 × 12" }], note: null, critical: false },
  { kind: "rest", title: "Rest", items: [], note: null, critical: false },
  { kind: "strength", title: "Shoulders", items: [{ type: "accessory", exercise: "Lateral raise", prescription: "3 × 15" }], note: null, critical: false },
  {
    kind: "run",
    title: "Run · Long",
    items: [{ type: "run", runType: "long", distanceMi: 8, paceSecPerMi: null, structure: null }],
    note: null,
    critical: false,
  },
];

export function weekSessions(weekStart: IsoDate): PlannedSessionDraft[] {
  return weekDates(weekStart).map((date) => ({ ...SPLIT[weekdayOf(date) - 1], date }));
}

/** This week, with today always a strength day ("Bench Day": bench 3 × 5 @ 185) so it can be logged and marked done. */
export function currentWeekSessions(today: IsoDate): PlannedSessionDraft[] {
  return weekSessions(weekStartOf(today)).map((s) =>
    s.date === today ? { ...s, kind: "strength", title: TODAY_TITLE, items: [bench(185)] } : s,
  );
}

/** Next week: a 12 mi long run and a 4th bench set, heavy against last week and this one. The week after stays unplanned. */
export function nextWeekSessions(weekStart: IsoDate): PlannedSessionDraft[] {
  return weekSessions(weekStart).map((s): PlannedSessionDraft => {
    if (s.title === "Run · Long") return { ...s, items: [{ type: "run", runType: "long", distanceMi: 12, paceSecPerMi: null, structure: null }] };
    if (s.title === "Chest + Tri") return { ...s, items: [{ ...bench(185), sets: [1, 2, 3, 4].map(() => ({ weightLb: 185, reps: 5 })) }] };
    return s;
  });
}

/** Two non-rest days this week, not today, with different sessions: the change_week spec swaps them. */
export function swapDays(today: IsoDate): [PlannedSessionDraft, PlannedSessionDraft] {
  const candidates = currentWeekSessions(today).filter((s) => s.date !== today && s.kind !== "rest");
  return [candidates[0], candidates[1]];
}

/** The quarter the Goals screen opens on (December plans next year's Q1). Mirrors defaultQuarter in goals/page.tsx. */
export function goalQuarter(today: IsoDate): QuarterId {
  return today.slice(5, 7) === "12" ? `${Number(today.slice(0, 4)) + 1}-Q1` : quarterOf(today);
}

/** Another quarter in the same year as goalQuarter, for the quarter tabs. */
export function otherQuarter(today: IsoDate): QuarterId {
  const q = goalQuarter(today);
  const n = Number(q.slice(6));
  return `${q.slice(0, 4)}-Q${n === 4 ? 3 : n + 1}`;
}

export function seededGoals(today: IsoDate): GoalDraft[] {
  const lift = (quarter: QuarterId, lift: "bench" | "squat" | "deadlift", label: string, baseline: number, target: number): GoalDraft => ({
    quarter,
    kind: "lift_1rm",
    label,
    lift,
    raceDistanceMi: null,
    baseline,
    target,
    unit: "lb",
    direction: "up",
  });
  return [
    // Needs far more than the +5 lb/week a bench 1RM can safely gain: at risk.
    lift(goalQuarter(today), "bench", "Bench 1RM", 215, 400),
    // Seeded squat sets estimate a 262.5 lb 1RM; a little more over many weeks is on track.
    lift(goalQuarter(today), "squat", "Squat 1RM", 250, 275),
    lift(otherQuarter(today), "deadlift", "Deadlift 1RM", 365, 405),
  ];
}

export function seededRecords(today: IsoDate): PersonalRecordDraft[] {
  return [
    { metric: "bench_1rm", value: 215, date: addDays(today, -30), source: "entered" },
    { metric: "squat_1rm", value: 250, date: addDays(today, -30), source: "entered" },
  ];
}

/** Chest + Tri on the first day of each of the last three weeks, so the History charts have points. */
export function seededLogs(today: IsoDate): SessionLogDraft[] {
  const weekStart = weekStartOf(today);
  return [175, 180, 185].map((weightLb, i) => ({
    date: addDays(weekStart, -7 * (3 - i)),
    plannedSessionId: null,
    title: "Chest + Tri",
    items: [
      { type: "strength", exercise: "Bench press", movement: "bench", sets: [1, 2, 3].map(() => ({ weightLb, reps: 5 })) },
      { type: "strength", exercise: "Squat", movement: "squat", sets: [1, 2, 3].map(() => ({ weightLb: weightLb + 40, reps: 5 })) },
    ],
    notes: null,
    rawText: "seeded",
  }));
}

export function seededWeights(today: IsoDate): Array<{ date: IsoDate; weightLb: number }> {
  const weekStart = weekStartOf(today);
  return [
    { date: addDays(weekStart, -21), weightLb: 180 },
    { date: addDays(weekStart, -14), weightLb: 179 },
    { date: addDays(weekStart, -7), weightLb: 178.5 },
  ];
}
