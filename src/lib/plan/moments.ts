import type {
  Goal,
  GoalAssessment,
  GoalKind,
  IsoDate,
  PlannedItem,
  PlannedSession,
  PlannedSessionDraft,
  SessionStatus,
  WeekPlan,
} from "@/domain/types";
import { quarterWeeks, trainingQuarterOf } from "@/lib/dates";
import { maxOf } from "./strength";
import { PLAN_TUNING } from "./tuning";

export type GoalMoment =
  | { kind: "attempt"; goalId: string; date: IsoDate; sessionId: string; planned: number; alreadyMet: boolean }
  | { kind: "short_test"; goalId: string; date: IsoDate; sessionId: string; planned: number }
  | { kind: "missing"; goalId: string }
  | { kind: "projected"; goalId: string; weekStart: IsoDate };

/** A goal touched by one planned session: an attempt at it, or a test for it that stops short. */
export interface GoalMark {
  goal: Goal;
  state: "attempt" | "short";
  planned: number;
  alreadyMet: boolean;
  /** The session was done; an attempt shows ✓. */
  done: boolean;
}

/** What a planned item offers toward a goal: the value it reaches, and whether it is a test. */
type Offer = { planned: number; isTest: boolean };

const strengthOffer = (item: PlannedItem, movement: string, value: (s: { weightLb: number | null; reps: number }) => number | null): Offer | null => {
  if (item.type !== "strength" || item.movement !== movement) return null;
  const planned = maxOf(item.sets.map(value));
  return planned === null ? null : { planned, isTest: item.isTest };
};

const raceOffer = (goal: Goal, item: PlannedItem): Offer | null =>
  item.type === "run" &&
  (item.runType === "race" || item.runType === "test") &&
  goal.raceDistanceMi !== null &&
  Math.abs(item.distanceMi - goal.raceDistanceMi) <= PLAN_TUNING.raceDistanceToleranceMi
    ? { planned: goal.target, isTest: true }
    : null;

/** How each goal kind shows up in a planned item; null kinds have no single attempt day. */
const OFFERS: Record<GoalKind, ((goal: Goal, item: PlannedItem) => Offer | null) | null> = {
  lift_1rm: (goal, item) => (goal.lift ? strengthOffer(item, goal.lift, (s) => s.weightLb) : null),
  pullup_reps: (_, item) => strengthOffer(item, "pullup", (s) => (s.weightLb === null ? s.reps : null)),
  run_distance: (_, item) => (item.type === "run" ? { planned: item.distanceMi, isTest: item.runType === "test" } : null),
  race_time: raceOffer,
  pace: raceOffer,
  weekly_mileage: null,
  bodyweight: null,
};

export const hasAttemptDay = (goal: Goal) => OFFERS[goal.kind] !== null;

const reaches = (goal: Goal, value: number) => (goal.direction === "up" ? value >= goal.target : value <= goal.target);

/**
 * The goal's mark on one session, if any. A session only counts for goals of its own training
 * quarter. An already-met goal is only marked by a test, so ordinary heavy days stay plain.
 */
export function markFor(
  goal: Goal,
  assessment: GoalAssessment | undefined,
  session: PlannedSessionDraft & { status?: SessionStatus },
): GoalMark | null {
  const offer = OFFERS[goal.kind];
  if (!offer || goal.status !== "active" || trainingQuarterOf(session.date) !== goal.quarter) return null;
  const alreadyMet = assessment?.status === "achieved";
  const offers = session.items.flatMap((item) => offer(goal, item) ?? []).filter((o) => o.isTest || !alreadyMet);
  if (offers.length === 0) return null;
  const best = offers.reduce((a, b) => ((goal.direction === "up" ? b.planned > a.planned : b.planned < a.planned) ? b : a));
  const attempt = reaches(goal, best.planned);
  if (!attempt && !best.isTest) return null;
  return { goal, state: attempt ? "attempt" : "short", planned: best.planned, alreadyMet, done: session.status === "done" };
}

/** Goal marks on one planned session, for any week shown (past ones included). */
export function sessionGoalMarks(session: PlannedSession, goals: Goal[], assessments: GoalAssessment[]): GoalMark[] {
  return goals.flatMap((g) => markFor(g, assessments.find((a) => a.goalId === g.id), session) ?? []);
}

/**
 * One moment per active goal, by priority: the first attempt from today on, else the first
 * short test from today on, else "missing" when the quarter's last training week is planned with
 * no attempt anywhere, else the projected attempt week (not for goals already achieved).
 */
export function goalMoments(input: { goals: Goal[]; assessments: GoalAssessment[]; plans: WeekPlan[]; today: IsoDate }): GoalMoment[] {
  const { assessments, plans, today } = input;
  const sessions = plans.flatMap((p) => p.sessions).sort((a, b) => a.date.localeCompare(b.date));
  const plannedWeeks = new Set(plans.map((p) => p.weekStart));

  return input.goals.flatMap((goal): GoalMoment[] => {
    if (goal.status !== "active") return [];
    const assessment = assessments.find((a) => a.goalId === goal.id);
    const marks = sessions.flatMap((s) => {
      const mark = markFor(goal, assessment, s);
      return mark ? [{ ...mark, session: s }] : [];
    });
    const upcoming = marks.filter((m) => m.session.date >= today);
    const base = { goalId: goal.id };

    const attempt = upcoming.find((m) => m.state === "attempt");
    if (attempt) {
      const { session, planned, alreadyMet } = attempt;
      return [{ ...base, kind: "attempt", date: session.date, sessionId: session.id, planned, alreadyMet }];
    }
    const short = upcoming.find((m) => m.state === "short");
    if (short) return [{ ...base, kind: "short_test", date: short.session.date, sessionId: short.session.id, planned: short.planned }];

    const achieved = assessment?.status === "achieved";
    const lastWeek = quarterWeeks(goal.quarter).at(-1);
    const noAttempt = !marks.some((m) => m.state === "attempt");
    if (hasAttemptDay(goal) && !achieved && lastWeek && plannedWeeks.has(lastWeek) && noAttempt) return [{ ...base, kind: "missing" }];

    const projected = assessment?.projectedAttemptWeek;
    return projected && !achieved ? [{ ...base, kind: "projected", weekStart: projected }] : [];
  });
}
