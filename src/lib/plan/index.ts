// CONTRACT — plan engine. Pure, deterministic functions: no I/O, no AI, no Date.now().
// Owner: plan-engine worker. Keep these exported signatures; implementations live in sibling files.
//
// estimate1RM(weightLb, reps): number
// best1RMFromSets(sets): number | null
// reviewWeek({ plan, logs, today, previousReview }): WeekReview
// assessGoals({ goals, records, logs, weights, timeOff, guardrails, today }): GoalAssessment[]
// goalMoments({ goals, assessments, plans, today }): GoalMoment[]; sessionGoalMarks(session, goals, assessments): GoalMark[]
// validateWeekPlan({ draft, previousWeeks, lastReview, records, logs, timeOff, guardrails, goals }): GuardrailViolation[]
// weekLoad(sessions): WeekLoad; loadVsUsual(week, usual): number | null
export { estimate1RM, best1RMFromSets } from "./strength";
export { reviewWeek } from "./review";
export { assessGoals, trainingWeeksRemaining } from "./goals";
export { validateWeekPlan } from "./validate";
export { goalMoments, sessionGoalMarks, hasAttemptDay, type GoalMoment, type GoalMark } from "./moments";
export { PLAN_TUNING } from "./tuning";
export { weekLoad, loadVsUsual, isHeavyWeek, HEAVY_WEEK_PCT, type WeekLoad } from "./load";
