/**
 * Heuristic constants for the plan engine. Guardrail numbers the user can change
 * live in Settings.guardrails; these are the engine's own judgement calls.
 */
export const PLAN_TUNING = {
  /**
   * A 1RM grows slower than the top working weight the guardrails cap, so the
   * safe weekly 1RM gain is this fraction of maxWeeklyLiftIncreaseLb[lift].
   */
  lift1RMGainFactor: 0.5,
  /** Safe weekly gain in max strict pull-up reps. */
  pullupRepsPerWeek: 0.5,
  /** Safe weekly pace improvement, s/mi. Race-time goals scale it by the race distance. */
  paceSecPerMiPerWeek: 2,
  /** Safe weekly bodyweight change, lb, either direction. */
  bodyweightLbPerWeek: 1.0,
  /** A planned run counts as done when the logged distance reaches this fraction of it. */
  runDoneFraction: 0.9,
  /** A long run up to this distance never trips long_run_jump: short runs grow freely. */
  longRunFreeMi: 3,
  /** mileage_jump is skipped when the reference week planned fewer miles than this. */
  mileageCheckMinMi: 5,
  /** weekly_mileage goals average this many full weeks before the current one. */
  mileageAverageWeeks: 3,
  /** A goal's raceDistanceMi matches a race record within this many miles (13.1 → half). */
  raceDistanceToleranceMi: 0.15,
} as const;
