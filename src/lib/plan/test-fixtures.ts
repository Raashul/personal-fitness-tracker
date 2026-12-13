// Small builders for plan-engine tests.
import type {
  Goal,
  IsoDate,
  PersonalRecord,
  PlannedItem,
  PlannedSession,
  RecordMetric,
  SessionKind,
  SessionLog,
  SetSpec,
  TrackedMovement,
  LoggedItem,
  WeekPlan,
} from "@/domain/types";
import { DEFAULT_SETTINGS } from "@/domain/types";
import { weekDates } from "@/lib/dates";

export const G = DEFAULT_SETTINGS.guardrails;

export const sets = (weightLb: number | null, ...reps: number[]): SetSpec[] => reps.map((r) => ({ weightLb, reps: r }));

export const lift = (movement: TrackedMovement, s: SetSpec[], isTest = false): PlannedItem => ({
  type: "strength",
  exercise: movement,
  movement,
  sets: s,
  isTest,
});
export const run = (distanceMi: number, runType: "long" | "tempo" | "easy" = "long"): PlannedItem => ({
  type: "run",
  runType,
  distanceMi,
  paceSecPerMi: null,
  structure: null,
});
export const accessory = (exercise: string): PlannedItem => ({ type: "accessory", exercise, prescription: "3 × 12" });

let seq = 0;
export function session(date: IsoDate, kind: SessionKind, items: PlannedItem[] = [], extra: Partial<PlannedSession> = {}): PlannedSession {
  return {
    id: `s${++seq}`,
    date,
    kind,
    title: kind === "rest" ? "Rest" : kind,
    items,
    note: null,
    critical: false,
    status: "planned",
    logId: null,
    ...extra,
  };
}

/** A week: overrides by day index (0 = the Sunday it starts on); every other day is Rest. */
export function week(weekStart: IsoDate, days: Record<number, { kind: SessionKind; items?: PlannedItem[] }>, extra: Partial<WeekPlan> = {}): WeekPlan {
  return {
    id: `w-${weekStart}`,
    quarter: "2027-Q1",
    weekNumber: 1,
    version: 1,
    source: "weekly",
    createdAt: `${weekStart}T00:00:00Z`,
    weekStart,
    isDeload: false,
    summary: "",
    sessions: weekDates(weekStart).map((d, i) => session(d, days[i]?.kind ?? "rest", days[i]?.items ?? [])),
    ...extra,
  };
}

export const loggedLift = (movement: TrackedMovement, s: SetSpec[]): LoggedItem => ({
  type: "strength",
  exercise: movement,
  movement,
  sets: s,
});
export const loggedRun = (distanceMi: number): LoggedItem => ({
  type: "run",
  runType: "long",
  distanceMi,
  durationSec: null,
  detail: null,
});

export function log(date: IsoDate, items: LoggedItem[], plannedSessionId: string | null = null): SessionLog {
  return {
    id: `l${++seq}`,
    createdAt: `${date}T12:00:00Z`,
    date,
    plannedSessionId,
    title: "log",
    items,
    notes: null,
    rawText: "",
  };
}

export const record = (metric: RecordMetric, value: number, date: IsoDate = "2026-11-01"): PersonalRecord => ({
  id: `r${++seq}`,
  metric,
  value,
  date,
  source: "entered",
});

export function goal(over: Partial<Goal> & Pick<Goal, "kind" | "target">): Goal {
  return {
    id: `g${++seq}`,
    quarter: "2027-Q1",
    label: over.kind,
    lift: null,
    raceDistanceMi: null,
    baseline: 0,
    unit: "lb",
    direction: "up",
    status: "active",
    result: null,
    createdAt: "2026-12-01T00:00:00Z",
    ...over,
  };
}
