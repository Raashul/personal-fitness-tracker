import type {
  Goal,
  Guardrails,
  GuardrailViolation,
  IsoDate,
  PersonalRecord,
  PlannedSessionDraft,
  SessionLog,
  SetSpec,
  TimeOff,
  TrackedMovement,
  WeekPlan,
  WeekPlanDraft,
  WeekReview,
} from "@/domain/types";
import { LiftKey } from "@/domain/types";
import { addDays, weekDates, weekdayOf } from "@/lib/dates";
import { weekFullyOff } from "./goals";
import { markFor } from "./moments";
import { PLAN_TUNING } from "./tuning";
import { MOVEMENT_NAME, current1RM, maxOf } from "./strength";

type Sessions = PlannedSessionDraft[];
const EPS = 1e-9;
const fmt = (x: number) => String(Math.round(x * 10) / 10);

/** Non-test planned sets of a movement, with the session date. */
function workingSets(sessions: Sessions, movement: TrackedMovement): Array<SetSpec & { date: IsoDate }> {
  return sessions.flatMap((s) =>
    s.items.flatMap((i) =>
      i.type === "strength" && i.movement === movement && !i.isTest ? i.sets.map((set) => ({ ...set, date: s.date })) : [],
    ),
  );
}

/** Heaviest non-test planned set of a movement (bodyweight sets ignored). */
function topSet(sessions: Sessions, movement: TrackedMovement): { weight: number; date: IsoDate } | null {
  let top: { weight: number; date: IsoDate } | null = null;
  for (const s of workingSets(sessions, movement)) {
    if (s.weightLb !== null && (top === null || s.weightLb > top.weight)) top = { weight: s.weightLb, date: s.date };
  }
  return top;
}

const totalPullupReps = (sessions: Sessions) => workingSets(sessions, "pullup").reduce((n, s) => n + s.reps, 0);
const runs = (sessions: Sessions) =>
  sessions.flatMap((s) => s.items.flatMap((i) => (i.type === "run" ? [{ mi: i.distanceMi, date: s.date }] : [])));
const longestRun = (sessions: Sessions) => runs(sessions).reduce((a, r) => Math.max(a, r.mi), 0);
const totalMiles = (sessions: Sessions) => runs(sessions).reduce((a, r) => a + r.mi, 0);

/**
 * The week to compare against: the most recent non-deload week that has the metric, else the
 * most recent week that has it. Skipping deloads lets the week after a deload return to the
 * pre-deload load without tripping a jump check.
 */
function referenceWeek(previous: WeekPlan[], has: (w: WeekPlan) => boolean): WeekPlan | null {
  return previous.find((w) => !w.isDeload && has(w)) ?? previous.find(has) ?? null;
}

function checkShape(draft: WeekPlanDraft): GuardrailViolation[] {
  const out: GuardrailViolation[] = [];
  const expected = weekDates(draft.weekStart);
  if (weekdayOf(draft.weekStart) !== 7) {
    out.push({ code: "shape", date: draft.weekStart, message: `weekStart ${draft.weekStart} is not a Sunday.` });
  }
  if (draft.sessions.length !== 7) {
    out.push({
      code: "shape",
      date: null,
      message: `Plan has ${draft.sessions.length} sessions; need exactly 7 (Sun..Sat, rest days included).`,
    });
  }
  const seen = new Set<IsoDate>();
  for (const s of draft.sessions) {
    if (!expected.includes(s.date)) {
      out.push({
        code: "shape",
        date: s.date,
        message: `"${s.title}" is dated ${s.date}, outside the week ${expected[0]}..${expected[6]}.`,
      });
    } else if (seen.has(s.date)) {
      out.push({ code: "shape", date: s.date, message: `More than one session on ${s.date}; plan one per day.` });
    }
    seen.add(s.date);
  }
  for (const d of expected) {
    if (!seen.has(d)) out.push({ code: "shape", date: d, message: `No session on ${d}; add one (use Rest for a day off).` });
  }
  return out;
}

function checkLifts(
  draft: WeekPlanDraft,
  previous: WeekPlan[],
  lastReview: WeekReview | null,
  records: PersonalRecord[],
  logs: SessionLog[],
  guardrails: Guardrails,
): GuardrailViolation[] {
  const out: GuardrailViolation[] = [];
  const failed = lastReview?.sessions.flatMap((s) => s.failedMovements) ?? [];

  for (const lift of LiftKey.options) {
    const name = MOVEMENT_NAME[lift];
    const top = topSet(draft.sessions, lift);
    if (!top) continue;

    const ref = referenceWeek(previous, (w) => topSet(w.sessions, lift) !== null);
    const refTop = ref && topSet(ref.sessions, lift);
    const cap = guardrails.maxWeeklyLiftIncreaseLb[lift];
    if (refTop && cap !== undefined && top.weight - refTop.weight > cap + EPS) {
      out.push({
        code: "lift_jump",
        date: top.date,
        message: `${name} top set ${fmt(top.weight)} is +${fmt(top.weight - refTop.weight)} lb over the week of ${ref.weekStart}'s ${fmt(refTop.weight)}; max +${fmt(cap)}.`,
      });
    }

    const oneRm = current1RM(lift, records, logs);
    const limit = oneRm === null ? null : (oneRm * guardrails.maxPlannedPctOf1RM) / 100;
    if (oneRm !== null && limit !== null && top.weight > limit + EPS) {
      out.push({
        code: "pct_of_1rm",
        date: top.date,
        message: `${name} ${fmt(top.weight)} is ${fmt((top.weight / oneRm) * 100)}% of the ${fmt(oneRm)} 1RM; max ${fmt(guardrails.maxPlannedPctOf1RM)}% (${fmt(limit)}) outside test days.`,
      });
    }
  }

  // A movement that failed last week repeats (or drops), never rises.
  const failedMovements = [...new Set(failed.map((f) => f.movement))];
  for (const m of failedMovements) {
    const entries = failed.filter((f) => f.movement === m);
    const name = MOVEMENT_NAME[m];
    const failedTop = maxOf(entries.flatMap((f) => f.planned.map((s) => s.weightLb)));
    const top = topSet(draft.sessions, m);
    if (failedTop !== null && top && top.weight > failedTop + EPS) {
      out.push({
        code: "lift_after_fail",
        date: top.date,
        message: `${name} failed last week at ${fmt(failedTop)}; this week's top set ${fmt(top.weight)} must not go up (repeat ${fmt(failedTop)}).`,
      });
    }
    if (m === "pullup") {
      // Bodyweight pull-ups have no weight to hold: hold the per-session rep total instead.
      const bwReps = (sets: SetSpec[]) => sets.filter((s) => s.weightLb === null).reduce((n, s) => n + s.reps, 0);
      const failedReps = maxOf(entries.map((f) => bwReps(f.planned))) ?? 0;
      const draftReps = maxOf(draft.sessions.map((s) => bwReps(workingSets([s], "pullup")))) ?? 0;
      if (failedReps > 0 && draftReps > failedReps) {
        out.push({
          code: "lift_after_fail",
          date: null,
          message: `Pull-ups failed last week at ${failedReps} total reps in a session; this week plans ${draftReps}, repeat ${failedReps} or fewer.`,
        });
      }
    }
  }
  return out;
}

function checkPullupsAndRuns(draft: WeekPlanDraft, previous: WeekPlan[], guardrails: Guardrails): GuardrailViolation[] {
  const out: GuardrailViolation[] = [];

  const reps = totalPullupReps(draft.sessions);
  const repRef = referenceWeek(previous, (w) => totalPullupReps(w.sessions) > 0);
  if (repRef) {
    const prev = totalPullupReps(repRef.sessions);
    if (reps - prev > guardrails.maxWeeklyPullupRepIncrease) {
      out.push({
        code: "pullup_jump",
        date: null,
        message: `Pull-ups total ${reps} reps is +${reps - prev} over the week of ${repRef.weekStart}'s ${prev}; max +${guardrails.maxWeeklyPullupRepIncrease}.`,
      });
    }
  }

  const long = longestRun(draft.sessions);
  const longRef = referenceWeek(previous, (w) => longestRun(w.sessions) > 0);
  if (longRef && long > PLAN_TUNING.longRunFreeMi) {
    const prev = longestRun(longRef.sessions);
    const max = prev * (1 + guardrails.maxLongRunIncreasePct / 100);
    if (long > max + EPS) {
      const date = runs(draft.sessions).find((r) => r.mi === long)?.date ?? null;
      out.push({
        code: "long_run_jump",
        date,
        message: `Long run ${fmt(long)} mi is +${fmt(((long - prev) / prev) * 100)}% over the week of ${longRef.weekStart}'s ${fmt(prev)} mi; max +${fmt(guardrails.maxLongRunIncreasePct)}% (${fmt(max)} mi).`,
      });
    }
  }

  const miles = totalMiles(draft.sessions);
  const mileRef = referenceWeek(previous, (w) => totalMiles(w.sessions) > 0);
  if (mileRef) {
    const prev = totalMiles(mileRef.sessions);
    const max = prev * (1 + guardrails.maxWeeklyMileageIncreasePct / 100);
    if (prev >= PLAN_TUNING.mileageCheckMinMi && miles > max + EPS) {
      out.push({
        code: "mileage_jump",
        date: null,
        message: `Weekly mileage ${fmt(miles)} mi is +${fmt(((miles - prev) / prev) * 100)}% over the week of ${mileRef.weekStart}'s ${fmt(prev)} mi; max +${fmt(guardrails.maxWeeklyMileageIncreasePct)}% (${fmt(max)} mi).`,
      });
    }
  }
  return out;
}

/**
 * Counts consecutive build weeks before the draft. A deload week, a week fully covered by
 * time off, or a gap with no plan resets the count.
 */
function checkDeload(draft: WeekPlanDraft, previous: WeekPlan[], timeOff: TimeOff[], guardrails: Guardrails): GuardrailViolation[] {
  const needed = guardrails.deloadEveryWeeks - 1;
  if (needed < 0 || draft.isDeload || weekFullyOff(draft.weekStart, timeOff)) return [];
  let streak = 0;
  let expected = addDays(draft.weekStart, -7);
  for (const w of previous) {
    if (streak >= needed) break;
    if (w.weekStart !== expected || w.isDeload || weekFullyOff(w.weekStart, timeOff)) return [];
    streak++;
    expected = addDays(expected, -7);
  }
  if (streak < needed) return [];
  return [
    {
      code: "deload_due",
      date: null,
      message: `${streak} build weeks in a row since the week of ${addDays(draft.weekStart, -7 * streak)}; deload every ${guardrails.deloadEveryWeeks} weeks, so this week must be a deload (isDeload true, lighter loads and volume).`,
    },
  ];
}

function checkTimeOff(draft: WeekPlanDraft, timeOff: TimeOff[]): GuardrailViolation[] {
  return draft.sessions.flatMap((s) => {
    const off = s.kind === "rest" ? undefined : timeOff.find((t) => t.start <= s.date && s.date <= t.end);
    return off
      ? [
          {
            code: "time_off_conflict" as const,
            date: s.date,
            message: `"${s.title}" on ${s.date} falls in time off (${off.kind}, ${off.start} to ${off.end}); make it Rest.`,
          },
        ]
      : [];
  });
}

/** A lift or pull-up test for an active goal of the week's quarter must work up to the target. */
function checkGoalTests(draft: WeekPlanDraft, goals: Goal[]): GuardrailViolation[] {
  return goals
    .filter((g) => g.kind === "lift_1rm" || g.kind === "pullup_reps")
    .flatMap((goal) =>
      draft.sessions.flatMap((s) => {
        const mark = markFor(goal, undefined, s);
        return mark?.state === "short"
          ? [
              {
                code: "goal_test_short" as const,
                date: s.date,
                message: `${goal.label} test on ${s.date} tops out at ${fmt(mark.planned)}, below the ${fmt(goal.target)} goal; work up to ${fmt(goal.target)} on test days.`,
              },
            ]
          : [];
      }),
    );
}

/**
 * Hard safety limits on an AI-built week. Returns [] when the plan is acceptable.
 * The AI layer regenerates on violations; this function never mutates the plan.
 */
export function validateWeekPlan(input: {
  draft: WeekPlanDraft;
  previousWeeks: WeekPlan[]; // most recent first, up to deloadEveryWeeks
  lastReview: WeekReview | null; // review of the week before draft.weekStart
  records: PersonalRecord[];
  logs: SessionLog[];
  timeOff: TimeOff[];
  guardrails: Guardrails;
  goals: Goal[]; // active goals; tests for the draft's quarter are checked against them
}): GuardrailViolation[] {
  const { draft, lastReview, records, logs, timeOff, guardrails, goals } = input;
  // Keep only the live (highest) version of each earlier week, most recent first.
  const live = new Map<IsoDate, WeekPlan>();
  for (const w of input.previousWeeks) {
    const cur = live.get(w.weekStart);
    if (w.weekStart < draft.weekStart && (!cur || w.version > cur.version)) live.set(w.weekStart, w);
  }
  const previous = [...live.values()].sort((a, b) => b.weekStart.localeCompare(a.weekStart));

  return [
    ...checkShape(draft),
    ...checkLifts(draft, previous, lastReview, records, logs, guardrails),
    ...checkPullupsAndRuns(draft, previous, guardrails),
    ...checkDeload(draft, previous, timeOff, guardrails),
    ...checkTimeOff(draft, timeOff),
    ...checkGoalTests(draft, goals),
  ];
}
