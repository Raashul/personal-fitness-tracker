// Shared domain contract. Every module imports its types from here.
// Zod schemas double as runtime validators for AI output and API input.
import { z } from "zod";

/** Calendar date, YYYY-MM-DD, in the user's timezone. */
export const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export type IsoDate = z.infer<typeof IsoDate>;

/** Calendar quarter id, e.g. "2027-Q1". */
export const QuarterId = z.string().regex(/^\d{4}-Q[1-4]$/);
export type QuarterId = z.infer<typeof QuarterId>;

/** The barbell lifts that carry a 1RM. Pull-ups are tracked as reps, not here. */
export const LiftKey = z.enum(["bench", "squat", "deadlift", "ohp"]);
export type LiftKey = z.infer<typeof LiftKey>;

/** A main movement whose progress is tracked: a barbell lift or pull-ups. */
export const TrackedMovement = z.enum(["bench", "squat", "deadlift", "ohp", "pullup"]);
export type TrackedMovement = z.infer<typeof TrackedMovement>;

// ---------------------------------------------------------------- goals

export const GoalKind = z.enum([
  "lift_1rm", // lift + target 1RM in lb
  "pullup_reps", // max strict bodyweight reps in one set
  "run_distance", // longest single run, mi
  "race_time", // finish time for raceDistanceMi, seconds
  "pace", // pace at raceDistanceMi, seconds per mile
  "weekly_mileage", // mi per week, averaged
  "bodyweight", // lb
]);
export type GoalKind = z.infer<typeof GoalKind>;

export const GoalUnit = z.enum(["lb", "reps", "mi", "sec", "sec_per_mi", "mi_per_week"]);
export type GoalUnit = z.infer<typeof GoalUnit>;

export const GoalDraft = z.object({
  quarter: QuarterId,
  kind: GoalKind,
  label: z.string().min(1), // "Bench 1RM", "Half marathon"
  lift: LiftKey.nullable(), // set only for lift_1rm
  raceDistanceMi: z.number().positive().nullable(), // set only for race_time and pace
  /** Value at the start of the quarter (or when the goal was set); null when unknown, as for goals entered after the fact. */
  baseline: z.number().nullable(),
  target: z.number(),
  unit: GoalUnit,
  /** "up" = higher is better (lifts, reps, distance); "down" = lower is better (time, pace, cutting weight). */
  direction: z.enum(["up", "down"]),
});
export type GoalDraft = z.infer<typeof GoalDraft>;

/** achieved / missed close a goal at the end of its quarter, with its result. */
export const GoalStatus = z.enum(["active", "replaced", "achieved", "missed", "dropped"]);
export type GoalStatus = z.infer<typeof GoalStatus>;

export const Goal = GoalDraft.extend({
  id: z.string(),
  status: GoalStatus,
  /** Final value; set when the goal is closed as achieved or missed. */
  result: z.number().nullable(),
  createdAt: z.string(), // ISO timestamp
});
export type Goal = z.infer<typeof Goal>;

/** Audit trail of every goal edit, with the user's own words as the reason. */
export const GoalChange = z.object({
  id: z.string(),
  goalId: z.string(),
  at: z.string(), // ISO timestamp
  op: z.enum(["add", "update", "drop"]),
  before: GoalDraft.nullable(),
  after: GoalDraft.nullable(),
  reason: z.string(),
});
export type GoalChange = z.infer<typeof GoalChange>;

// ---------------------------------------------------------------- records (current bests)

export const RecordMetric = z.enum([
  "bench_1rm",
  "squat_1rm",
  "deadlift_1rm",
  "ohp_1rm",
  "pullup_max_reps",
  "longest_run_mi",
  "race_5k_sec",
  "race_10k_sec",
  "race_half_sec",
  "race_full_sec",
  "weekly_mileage_mi",
]);
export type RecordMetric = z.infer<typeof RecordMetric>;

export const PersonalRecordDraft = z.object({
  metric: RecordMetric,
  value: z.number(),
  date: IsoDate,
  /** entered = user told us; tested = a true max attempt that was logged; estimated = derived from a rep set. */
  source: z.enum(["entered", "tested", "estimated"]),
});
export type PersonalRecordDraft = z.infer<typeof PersonalRecordDraft>;
export const PersonalRecord = PersonalRecordDraft.extend({ id: z.string() });
export type PersonalRecord = z.infer<typeof PersonalRecord>;

// ---------------------------------------------------------------- plan

export const SetSpec = z.object({
  weightLb: z.number().nullable(), // null = bodyweight
  reps: z.number().int().positive(),
});
export type SetSpec = z.infer<typeof SetSpec>;

export const RunType = z.enum(["easy", "long", "tempo", "intervals", "race", "test"]);
export type RunType = z.infer<typeof RunType>;

export const PlannedItem = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("strength"),
    exercise: z.string(), // display name, "Bench press"
    movement: TrackedMovement.nullable(), // set for tracked main lifts and pull-ups
    sets: z.array(SetSpec).min(1), // one entry per set, e.g. pull-ups 11,10,9,8,8
    isTest: z.boolean(), // a 1RM / max-reps test
  }),
  z.object({
    type: z.literal("accessory"),
    exercise: z.string(),
    prescription: z.string(), // "3 × 12", "3 × 15 @ 30 lb"
  }),
  z.object({
    type: z.literal("run"),
    runType: RunType,
    distanceMi: z.number().positive(),
    paceSecPerMi: z.object({ min: z.number(), max: z.number() }).nullable(), // target range; min = faster
    structure: z.string().nullable(), // "1 easy, 2 @ 8:05/mi, 1 easy"
  }),
]);
export type PlannedItem = z.infer<typeof PlannedItem>;

export const SessionKind = z.enum(["strength", "run", "rest", "other"]);
export type SessionKind = z.infer<typeof SessionKind>;

export const SessionStatus = z.enum(["planned", "done", "partial", "missed", "skipped"]);
export type SessionStatus = z.infer<typeof SessionStatus>;

export const PlannedSessionDraft = z.object({
  date: IsoDate,
  kind: SessionKind,
  title: z.string(), // "Chest + Tri", "Run · Tempo", "Rest", "Climbing"
  items: z.array(PlannedItem),
  note: z.string().nullable(), // coach note shown under the session
  /** Goal-critical (a 1RM test, peak long run, pre-race session): the coach pushes back on skipping it. */
  critical: z.boolean(),
});
export type PlannedSessionDraft = z.infer<typeof PlannedSessionDraft>;

export const PlannedSession = PlannedSessionDraft.extend({
  id: z.string(),
  status: SessionStatus,
  logId: z.string().nullable(),
});
export type PlannedSession = z.infer<typeof PlannedSession>;

export const PlanSource = z.enum(["initial", "weekly", "on_demand", "chat_change"]);
export type PlanSource = z.infer<typeof PlanSource>;

export const WeekPlanDraft = z.object({
  weekStart: IsoDate, // Sunday
  isDeload: z.boolean(),
  /** Coach note at the top of the week: what changed and why. */
  summary: z.string(),
  sessions: z.array(PlannedSessionDraft), // 7 entries, Sun..Sat, rest days included
});
export type WeekPlanDraft = z.infer<typeof WeekPlanDraft>;

export const WeekPlan = WeekPlanDraft.extend({
  id: z.string(),
  quarter: QuarterId,
  weekNumber: z.number().int(), // 1-based week within the quarter
  version: z.number().int(), // bumps on every change; the highest version is live
  source: PlanSource,
  sessions: z.array(PlannedSession),
  createdAt: z.string(),
});
export type WeekPlan = z.infer<typeof WeekPlan>;

// ---------------------------------------------------------------- logs

export const LoggedItem = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("strength"),
    exercise: z.string(),
    movement: TrackedMovement.nullable(),
    sets: z.array(SetSpec).min(1), // what was actually done, set by set
  }),
  z.object({
    type: z.literal("accessory"),
    exercise: z.string(),
    done: z.boolean(),
    detail: z.string().nullable(), // "3 × 12 bodyweight"
  }),
  z.object({
    type: z.literal("run"),
    runType: RunType,
    distanceMi: z.number().positive(),
    durationSec: z.number().positive().nullable(),
    detail: z.string().nullable(), // "tempo avg 8:02/mi"
  }),
]);
export type LoggedItem = z.infer<typeof LoggedItem>;

export const SessionLogDraft = z.object({
  date: IsoDate,
  plannedSessionId: z.string().nullable(), // the planned session this fulfils, if any
  title: z.string(),
  items: z.array(LoggedItem),
  notes: z.string().nullable(), // "lower back tight on last set"
  rawText: z.string(), // the user's own words, kept for history
});
export type SessionLogDraft = z.infer<typeof SessionLogDraft>;
export const SessionLog = SessionLogDraft.extend({ id: z.string(), createdAt: z.string() });
export type SessionLog = z.infer<typeof SessionLog>;

// ---------------------------------------------------------------- weight, time off, settings

export const WeightEntryDraft = z.object({ date: IsoDate, weightLb: z.number().positive() });
export type WeightEntryDraft = z.infer<typeof WeightEntryDraft>;
export const WeightEntry = WeightEntryDraft.extend({ id: z.string() });
export type WeightEntry = z.infer<typeof WeightEntry>;

export const TimeOffDraft = z.object({
  start: IsoDate,
  end: IsoDate, // inclusive
  kind: z.enum(["holiday", "travel", "sick", "injury", "other"]),
  note: z.string().nullable(),
});
export type TimeOffDraft = z.infer<typeof TimeOffDraft>;
export const TimeOff = TimeOffDraft.extend({ id: z.string() });
export type TimeOff = z.infer<typeof TimeOff>;

/** ISO weekday: 1 = Monday … 7 = Sunday. */
export const Weekday = z.number().int().min(1).max(7);
export type Weekday = z.infer<typeof Weekday>;

export const SplitDay = z.object({
  weekday: Weekday,
  kind: SessionKind,
  title: z.string(), // "Chest + Tri", "Run · Quality", "Run · Long", "Rest", "Climbing"
});
export type SplitDay = z.infer<typeof SplitDay>;

export const Guardrails = z.object({
  /** Max increase of a lift's top working weight from one week to the next. */
  maxWeeklyLiftIncreaseLb: z.record(LiftKey, z.number()),
  /** Max increase of total planned pull-up reps from one week to the next. */
  maxWeeklyPullupRepIncrease: z.number(),
  /** Max week-over-week growth of the long run, percent. */
  maxLongRunIncreasePct: z.number(),
  /** Max week-over-week growth of total weekly mileage, percent. */
  maxWeeklyMileageIncreasePct: z.number(),
  /** A deload week at least this often. */
  deloadEveryWeeks: z.number().int(),
  /** Planned weights never exceed this % of the current 1RM, except on test days. */
  maxPlannedPctOf1RM: z.number(),
});
export type Guardrails = z.infer<typeof Guardrails>;

export const Settings = z.object({
  split: z.array(SplitDay).length(7),
  guardrails: Guardrails,
  timezone: z.string(), // IANA, e.g. "America/New_York"
});
export type Settings = z.infer<typeof Settings>;

export const DEFAULT_SETTINGS: Settings = {
  split: [
    { weekday: 1, kind: "strength", title: "Chest + Tri" },
    { weekday: 2, kind: "run", title: "Run · Quality" },
    { weekday: 3, kind: "strength", title: "Back + Bi" },
    { weekday: 4, kind: "strength", title: "Legs" },
    { weekday: 5, kind: "rest", title: "Rest" },
    { weekday: 6, kind: "strength", title: "Shoulders" },
    { weekday: 7, kind: "run", title: "Run · Long" },
  ],
  guardrails: {
    maxWeeklyLiftIncreaseLb: { bench: 10, squat: 15, deadlift: 15, ohp: 5 },
    maxWeeklyPullupRepIncrease: 4,
    maxLongRunIncreasePct: 15,
    maxWeeklyMileageIncreasePct: 15,
    deloadEveryWeeks: 5,
    maxPlannedPctOf1RM: 92.5,
  },
  // Set once when settings are first created. APP_TIMEZONE wins; else the server's zone (UTC on Vercel).
  timezone: process.env.APP_TIMEZONE || Intl.DateTimeFormat().resolvedOptions().timeZone,
};

// ---------------------------------------------------------------- chat + proposals

/**
 * Anything the coach wants to write is a proposal. Nothing is saved until the
 * user taps Save / Apply on the card. Every write in the app goes through here.
 */
export const Proposal = z.discriminatedUnion("type", [
  z.object({ type: z.literal("log_session"), log: SessionLogDraft }),
  z.object({ type: z.literal("log_weight"), entry: WeightEntryDraft }),
  z.object({
    type: z.literal("change_week"),
    weekStart: IsoDate,
    /** Only the days that change. after = null removes the session (becomes rest). */
    changes: z.array(
      z.object({
        date: IsoDate,
        before: PlannedSessionDraft.nullable(),
        after: PlannedSessionDraft.nullable(),
      }),
    ),
    concern: z.string().nullable(), // trainer's heads-up shown on the card
  }),
  z.object({
    type: z.literal("change_goals"),
    changes: z.array(
      z.object({
        op: z.enum(["add", "update", "drop"]),
        goalId: z.string().nullable(), // required for update/drop
        goal: GoalDraft.nullable(), // required for add/update
        reason: z.string(), // the user's words
      }),
    ),
  }),
  z.object({ type: z.literal("set_records"), records: z.array(PersonalRecordDraft) }),
  z.object({ type: z.literal("set_time_off"), entries: z.array(TimeOffDraft) }),
  z.object({ type: z.literal("update_split"), split: z.array(SplitDay).length(7), reason: z.string() }),
  z.object({ type: z.literal("replan"), weekStart: IsoDate, reason: z.string() }),
]);
export type Proposal = z.infer<typeof Proposal>;
export type ProposalType = Proposal["type"];

export const ProposalStatus = z.enum(["pending", "applied", "dismissed"]);
export type ProposalStatus = z.infer<typeof ProposalStatus>;

export const ChatMessage = z.object({
  id: z.string(),
  role: z.enum(["user", "assistant"]),
  text: z.string(),
  proposal: Proposal.nullable(),
  proposalStatus: ProposalStatus.nullable(),
  createdAt: z.string(),
});
export type ChatMessage = z.infer<typeof ChatMessage>;

// ---------------------------------------------------------------- derived (computed, never stored)

export type GoalAssessmentStatus = "on_track" | "at_risk" | "achieved" | "no_data";

export interface GoalAssessment {
  goalId: string;
  current: number | null; // best current value (est. 1RM, reps, longest run…)
  /** Change per remaining training week needed to hit target (in goal units, signed by direction). */
  requiredWeeklyChange: number | null;
  /** Largest change per week the guardrails allow, in goal units. */
  maxSafeWeeklyChange: number | null;
  trainingWeeksRemaining: number; // excludes time-off and deload weeks
  /**
   * Week (Sunday) the target is projected reachable at the safe weekly rate, within the goal's
   * quarter. The current week once achieved; null without a current value or safe rate.
   */
  projectedAttemptWeek: IsoDate | null;
  status: GoalAssessmentStatus;
  explanation: string; // one line, plain words
}

export interface SessionReview {
  plannedSessionId: string;
  date: IsoDate;
  title: string;
  status: SessionStatus;
  logId: string | null;
  /** Tracked lifts where actual sets fell short of planned reps at the planned weight. */
  failedMovements: Array<{ movement: TrackedMovement; planned: SetSpec[]; actual: SetSpec[] }>;
}

export interface WeekReview {
  weekStart: IsoDate;
  sessions: SessionReview[];
  missedSessionIds: string[];
  /** Movements that failed this week and also the week before: drop 5–10%. */
  repeatedFailures: TrackedMovement[];
}

export interface GuardrailViolation {
  code:
    | "lift_jump" // a lift's top weight rose more than allowed
    | "lift_after_fail" // a lift that failed last week went up
    | "pct_of_1rm" // planned weight above maxPlannedPctOf1RM (non-test)
    | "pullup_jump"
    | "long_run_jump"
    | "mileage_jump"
    | "deload_due" // no deload within deloadEveryWeeks
    | "time_off_conflict" // a session planned during time off
    | "goal_test_short" // a goal lift or pull-up test that tops out below the target
    | "shape"; // not 7 days, dates outside the week, duplicate dates
  date: IsoDate | null;
  message: string;
}

/** Everything the coach sees on each turn. Built by the data layer. */
export interface CoachContext {
  today: IsoDate;
  quarter: QuarterId;
  weekNumber: number;
  settings: Settings;
  goals: Goal[]; // active goals, all quarters
  goalChanges: GoalChange[]; // recent
  assessments: GoalAssessment[];
  currentWeek: WeekPlan | null;
  /** Live plans of the weeks after currentWeek inside the planning window, oldest first. */
  upcomingWeeks: WeekPlan[];
  lastWeekReview: WeekReview | null;
  recentLogs: SessionLog[]; // last ~6 weeks
  records: PersonalRecord[];
  weights: WeightEntry[]; // last ~12 weeks
  timeOff: TimeOff[]; // upcoming and recent
}
