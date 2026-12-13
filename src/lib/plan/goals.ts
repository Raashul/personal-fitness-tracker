import type {
  Goal,
  GoalAssessment,
  GoalAssessmentStatus,
  GoalUnit,
  Guardrails,
  IsoDate,
  PersonalRecord,
  QuarterId,
  RecordMetric,
  SessionLog,
  TimeOff,
  WeightEntry,
} from "@/domain/types";
import { addDays, quarterWeeks, weekDates, weekStartOf } from "@/lib/dates";
import { PLAN_TUNING } from "./tuning";
import { current1RM, loggedSets, maxOf, minOf, recordValues } from "./strength";

const RACE_RECORDS: Array<{ metric: RecordMetric; distanceMi: number }> = [
  { metric: "race_5k_sec", distanceMi: 3.10686 },
  { metric: "race_10k_sec", distanceMi: 6.21371 },
  { metric: "race_half_sec", distanceMi: 13.1094 },
  { metric: "race_full_sec", distanceMi: 26.2188 },
];

const round = (x: number, places: number) => Math.round(x * 10 ** places) / 10 ** places;

export function weekFullyOff(weekStart: IsoDate, timeOff: TimeOff[]): boolean {
  return weekDates(weekStart).every((d) => timeOff.some((t) => t.start <= d && d <= t.end));
}

/** Weeks from the one after `today` through the quarter's last training week that are not fully off. */
function activeWeeksAhead(quarter: QuarterId, today: IsoDate, timeOff: TimeOff[]): IsoDate[] {
  const last = quarterWeeks(quarter).at(-1);
  const out: IsoDate[] = [];
  if (!last) return out;
  for (let w = addDays(weekStartOf(today), 7); w <= last; w = addDays(w, 7)) {
    if (!weekFullyOff(w, timeOff)) out.push(w);
  }
  return out;
}

/** Active weeks minus one expected deload per deloadEveryWeeks of them. */
const trainingWeeksIn = (activeWeeks: number, deloadEveryWeeks: number) =>
  activeWeeks - (deloadEveryWeeks > 0 ? Math.floor(activeWeeks / deloadEveryWeeks) : 0);

/**
 * Training weeks left for a goal: weeks from the one after `today` through the quarter's
 * last training week (ramp-in weeks before the quarter count: they still build toward it),
 * minus weeks fully covered by time off, minus one expected deload per deloadEveryWeeks weeks.
 */
export function trainingWeeksRemaining(quarter: QuarterId, today: IsoDate, timeOff: TimeOff[], deloadEveryWeeks: number): number {
  return trainingWeeksIn(activeWeeksAhead(quarter, today, timeOff).length, deloadEveryWeeks);
}

/**
 * The week the goal is projected reachable at the safe weekly rate: the first week after `today`
 * by which enough training weeks (same counting as trainingWeeksRemaining) have passed, kept within
 * the goal's quarter. The current week when already achieved; null without a current value or rate.
 */
function projectedAttemptWeek(
  goal: Goal,
  current: number | null,
  maxSafe: number | null,
  achieved: boolean,
  today: IsoDate,
  timeOff: TimeOff[],
  deloadEveryWeeks: number,
): IsoDate | null {
  if (achieved) return weekStartOf(today);
  if (current === null || maxSafe === null) return null;
  const weeks = quarterWeeks(goal.quarter);
  const [first, last] = [weeks[0], weeks[weeks.length - 1]];
  const needed = maxSafe === 0 ? Infinity : Math.ceil(Math.abs(goal.target - current) / Math.abs(maxSafe) - 1e-9);
  const active = activeWeeksAhead(goal.quarter, today, timeOff);
  const ready = active.find((_, i) => trainingWeeksIn(i + 1, deloadEveryWeeks) >= needed) ?? last;
  return ready < first ? first : ready;
}

function runMiles(logs: SessionLog[]): Array<{ date: IsoDate; mi: number }> {
  return logs.flatMap((l) => l.items.flatMap((i) => (i.type === "run" ? [{ date: l.date, mi: i.distanceMi }] : [])));
}

/** Race record (best time) for a distance, with the canonical race distance. */
function raceRecord(distanceMi: number | null, records: PersonalRecord[]): { sec: number; distanceMi: number } | null {
  if (distanceMi === null) return null;
  const race = RACE_RECORDS.find((r) => Math.abs(r.distanceMi - distanceMi) <= PLAN_TUNING.raceDistanceToleranceMi);
  const sec = race ? minOf(recordValues(records, race.metric)) : null;
  return race && sec !== null ? { sec, distanceMi: race.distanceMi } : null;
}

/**
 * weekly_mileage: average of the last full weeks before the current one. If no run was logged
 * in that window, falls back to the latest weekly_mileage_mi record, else null.
 */
function currentWeeklyMileage(logs: SessionLog[], records: PersonalRecord[], today: IsoDate): number | null {
  const n = PLAN_TUNING.mileageAverageWeeks;
  const windowStart = addDays(weekStartOf(today), -7 * n);
  const windowEnd = addDays(weekStartOf(today), -1);
  const runs = runMiles(logs).filter((r) => r.date >= windowStart && r.date <= windowEnd);
  if (runs.length) return round(runs.reduce((sum, r) => sum + r.mi, 0) / n, 1);
  const latest = records
    .filter((r) => r.metric === "weekly_mileage_mi")
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  return latest?.value ?? null;
}

function latestWeeklyAverageWeight(weights: WeightEntry[]): number | null {
  if (!weights.length) return null;
  const latestWeek = weights.map((w) => weekStartOf(w.date)).sort().at(-1)!;
  const inWeek = weights.filter((w) => weekStartOf(w.date) === latestWeek);
  return round(inWeek.reduce((sum, w) => sum + w.weightLb, 0) / inWeek.length, 1);
}

function currentValue(goal: Goal, records: PersonalRecord[], logs: SessionLog[], weights: WeightEntry[], today: IsoDate): number | null {
  switch (goal.kind) {
    case "lift_1rm":
      return goal.lift ? current1RM(goal.lift, records, logs) : null;
    case "pullup_reps":
      return maxOf([
        ...recordValues(records, "pullup_max_reps"),
        ...loggedSets(logs, "pullup").map((s) => (s.weightLb === null ? s.reps : null)),
      ]);
    case "run_distance":
      return maxOf([...recordValues(records, "longest_run_mi"), ...runMiles(logs).map((r) => r.mi)]);
    case "weekly_mileage":
      return currentWeeklyMileage(logs, records, today);
    case "race_time":
      return raceRecord(goal.raceDistanceMi, records)?.sec ?? null;
    case "pace": {
      const race = raceRecord(goal.raceDistanceMi, records);
      return race ? round(race.sec / race.distanceMi, 1) : null;
    }
    case "bodyweight":
      return latestWeeklyAverageWeight(weights);
  }
}

/**
 * Largest safe weekly change, signed by the goal's direction.
 * - lift_1rm: lift1RMGainFactor × the weekly top-weight cap (a 1RM moves slower than working weight).
 * - long run / mileage: current × the guardrail percent, linear (conservative vs compounding).
 * - race_time: paceSecPerMiPerWeek × race distance; pace: paceSecPerMiPerWeek; bodyweight: bodyweightLbPerWeek.
 */
function maxSafeWeeklyChange(goal: Goal, current: number, guardrails: Guardrails): number | null {
  const sign = goal.direction === "up" ? 1 : -1;
  const magnitude = ((): number | null => {
    switch (goal.kind) {
      case "lift_1rm":
        return goal.lift ? (guardrails.maxWeeklyLiftIncreaseLb[goal.lift] ?? 0) * PLAN_TUNING.lift1RMGainFactor : null;
      case "pullup_reps":
        return PLAN_TUNING.pullupRepsPerWeek;
      case "run_distance":
        return (current * guardrails.maxLongRunIncreasePct) / 100;
      case "weekly_mileage":
        return (current * guardrails.maxWeeklyMileageIncreasePct) / 100;
      case "race_time":
        return goal.raceDistanceMi === null ? null : PLAN_TUNING.paceSecPerMiPerWeek * goal.raceDistanceMi;
      case "pace":
        return PLAN_TUNING.paceSecPerMiPerWeek;
      case "bodyweight":
        return PLAN_TUNING.bodyweightLbPerWeek;
    }
  })();
  return magnitude === null ? null : round(sign * magnitude, 2);
}

const UNIT_LABEL: Record<GoalUnit, string> = {
  lb: "lb",
  reps: "reps",
  mi: "mi",
  sec: "s",
  sec_per_mi: "s/mi",
  mi_per_week: "mi/wk",
};

const fmt = (x: number) => String(round(x, 1) === 0 ? 0 : round(x, 1));
const signed = (x: number) => (round(x, 1) > 0 ? `+${fmt(x)}` : fmt(x));

/**
 * Where each goal stands: current value (from records and logs), the weekly change
 * needed over the remaining training weeks (time-off and deload weeks excluded),
 * the max weekly change the guardrails allow, and on_track / at_risk / achieved.
 */
export function assessGoals(input: {
  goals: Goal[];
  records: PersonalRecord[];
  logs: SessionLog[];
  weights: WeightEntry[];
  timeOff: TimeOff[];
  guardrails: Guardrails;
  today: IsoDate;
}): GoalAssessment[] {
  const { today, guardrails, timeOff } = input;
  const records = input.records.filter((r) => r.date <= today);
  const logs = input.logs.filter((l) => l.date <= today);
  const weights = input.weights.filter((w) => w.date <= today);

  return input.goals.map((goal): GoalAssessment => {
    const unit = UNIT_LABEL[goal.unit];
    const weeks = trainingWeeksRemaining(goal.quarter, today, timeOff, guardrails.deloadEveryWeeks);
    const current = currentValue(goal, records, logs, weights, today);
    const base = { goalId: goal.id, current, trainingWeeksRemaining: weeks };

    if (current === null) {
      return {
        ...base,
        projectedAttemptWeek: null,
        requiredWeeklyChange: null,
        maxSafeWeeklyChange: null,
        status: "no_data",
        explanation: `No ${goal.label} data yet; log it or tell me your current best.`,
      };
    }
    const maxSafe = maxSafeWeeklyChange(goal, current, guardrails);
    const achieved = goal.direction === "up" ? current >= goal.target : current <= goal.target;
    const projected = projectedAttemptWeek(goal, current, maxSafe, achieved, today, timeOff, guardrails.deloadEveryWeeks);
    const required = weeks > 0 ? round((goal.target - current) / weeks, 2) : null;

    let status: GoalAssessmentStatus;
    let explanation: string;
    if (achieved) {
      status = "achieved";
      explanation = `At ${fmt(current)} ${unit}, target ${fmt(goal.target)} ${unit} is met.`;
    } else if (required === null) {
      status = "at_risk";
      explanation = `No training weeks left; at ${fmt(current)} ${unit} vs target ${fmt(goal.target)} ${unit}.`;
    } else {
      status = maxSafe !== null && Math.abs(required) > Math.abs(maxSafe) + 1e-9 ? "at_risk" : "on_track";
      const safe = maxSafe === null ? "" : `; safe max is ${signed(maxSafe)}`;
      explanation = `Needs ${signed(required)} ${unit}/week over ${weeks} weeks${safe}.`;
    }
    return {
      ...base,
      requiredWeeklyChange: required,
      maxSafeWeeklyChange: maxSafe,
      projectedAttemptWeek: projected,
      status,
      explanation,
    };
  });
}
