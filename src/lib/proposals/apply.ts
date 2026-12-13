// CONTRACT — applies a confirmed proposal. Owner: data/server worker.
import "server-only";
import type {
  IsoDate,
  LiftKey,
  PersonalRecord,
  PersonalRecordDraft,
  PlannedItem,
  PlannedSession,
  PlannedSessionDraft,
  PlanSource,
  Proposal,
  RecordMetric,
  SessionLogDraft,
  TimeOffDraft,
  WeekPlan,
  WeekPlanDraft,
} from "@/domain/types";
import type { Db } from "@/db/client";
import * as repo from "@/db/repo";
import {
  addDays,
  PLAN_HORIZON_WEEKS,
  planWindow,
  trainingQuarterOf,
  weekDates,
  weekdayOf,
  weekNumberInQuarter,
  weekStartOf,
} from "@/lib/dates";
import { estimate1RM, validateWeekPlan } from "@/lib/plan";
import { generateWeekPlans, type PlanViolation } from "@/lib/ai";
import { ApplyError, callCoach, CoachUnavailableError } from "./errors";

export interface ApplyResult {
  /** Plain-language list of what changed, e.g. ["Logged Chest + Tri", "Week 3 updated (v4)"]. */
  effects: string[];
}

/**
 * Applies one proposal. Effects by type:
 * - log_session: adds the log; marks the matched planned session done/partial in a new plan version.
 * - log_weight / set_records / set_time_off: inserts rows; time off overlapping the planning window replans
 *   from the earliest affected week through the end of the window.
 * - change_week: writes a new version of that week with the changed days (source "chat_change").
 * - change_goals: applies adds/updates/drops with reasons, then replans the window from today on.
 * - update_split: saves settings, then replans the window from today on.
 * - replan: regenerates from the given week through the end of the window (source "on_demand").
 *
 * The write itself always lands; a follow-on replan that fails because the coach is
 * unavailable is reported in `effects` instead of failing the whole apply.
 * Only `replan` throws CoachUnavailableError, since the replan is the whole point.
 */
export async function applyProposal(db: Db, proposal: Proposal, today: IsoDate): Promise<ApplyResult> {
  switch (proposal.type) {
    case "log_session":
      return applyLogSession(db, proposal.log);
    case "log_weight": {
      const w = await repo.upsertWeight(db, proposal.entry);
      return { effects: [`Logged weight ${w.weightLb} lb on ${w.date}`] };
    }
    case "set_records": {
      const saved = await repo.addRecords(db, proposal.records);
      return { effects: saved.map((r) => `Record set: ${recordLabel(r.metric, r.value)}`) };
    }
    case "set_time_off":
      return applyTimeOff(db, proposal.entries, today);
    case "change_week":
      return applyChangeWeek(db, proposal.weekStart, proposal.changes);
    case "change_goals":
      return applyChangeGoals(db, proposal.changes, today);
    case "update_split": {
      const settings = await repo.getSettings(db);
      await repo.saveSettings(db, { ...settings, split: proposal.split });
      const effects = ["Weekly split updated"];
      effects.push(await replanAfterWrite(db, today, `split change: ${proposal.reason}`, today));
      return { effects };
    }
    case "replan": {
      const plans = await replanWeeks(db, proposal.weekStart, {
        reason: proposal.reason,
        source: "on_demand",
        today,
        keepBefore: today,
      });
      return { effects: [replannedLine(plans)] };
    }
  }
}

// ---------------------------------------------------------------- log_session

async function applyLogSession(db: Db, draft: SessionLogDraft): Promise<ApplyResult> {
  const effects: string[] = [];
  const plan = await repo.getWeekPlan(db, weekStartOf(draft.date));
  const planned = plan ? findPlannedSession(plan, draft) : null;

  const log = await repo.addLog(db, { ...draft, plannedSessionId: planned?.id ?? draft.plannedSessionId });
  effects.push(`Logged ${log.title}`);

  if (plan && planned) {
    const status = completionOf(planned, draft);
    const sessions = plan.sessions.map((s) => (s.id === planned.id ? { ...s, status, logId: log.id } : s));
    const saved = await repo.saveWeekPlan(db, { ...plan, sessions }, "chat_change");
    effects.push(`Marked ${planned.title} ${status} (week ${saved.weekNumber} v${saved.version})`);
  }

  const newRecords = recordsFromLog(draft, planned, await repo.listRecords(db));
  const saved = await repo.addRecords(db, newRecords);
  for (const r of saved) effects.push(`New record: ${recordLabel(r.metric, r.value)}${r.source === "estimated" ? " (est.)" : ""}`);
  return { effects };
}

/** By id when the log names one, else the open session on the log's date (matching run vs strength when possible). */
export function findPlannedSession(plan: WeekPlan, log: SessionLogDraft): PlannedSession | null {
  if (log.plannedSessionId) {
    const byId = plan.sessions.find((s) => s.id === log.plannedSessionId);
    if (byId) return byId;
  }
  const open = plan.sessions.filter((s) => s.date === log.date && s.kind !== "rest" && s.logId === null);
  const kind = log.items.some((i) => i.type === "run") ? "run" : log.items.some((i) => i.type === "strength") ? "strength" : null;
  return open.find((s) => s.kind === kind) ?? open[0] ?? null;
}

/**
 * "partial" when a planned main item (tracked lift, strength exercise, run) is missing,
 * fewer than half its sets were done, or the run covered under 80% of the distance.
 * Missed reps still count as done: the review flags those as failed lifts.
 */
export function completionOf(planned: PlannedSession, log: SessionLogDraft): "done" | "partial" {
  const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const loggedRunMi = log.items.reduce((sum, i) => (i.type === "run" ? sum + i.distanceMi : sum), 0);
  for (const item of planned.items) {
    if (item.type === "strength") {
      const match = log.items.find(
        (l) => l.type === "strength" && (item.movement ? l.movement === item.movement : sameName(l.exercise, item.exercise)),
      );
      if (!match || match.type !== "strength" || match.sets.length * 2 < item.sets.length) return "partial";
    } else if (item.type === "run") {
      if (loggedRunMi < item.distanceMi * 0.8) return "partial";
    }
  }
  return "done";
}

// ---------------------------------------------------------------- records

const LIFTS: readonly LiftKey[] = ["bench", "squat", "deadlift", "ohp"];
const LOWER_IS_BETTER = new Set<RecordMetric>(["race_5k_sec", "race_10k_sec", "race_half_sec", "race_full_sec"]);
const RACES: Array<{ metric: RecordMetric; mi: number }> = [
  { metric: "race_5k_sec", mi: 3.107 },
  { metric: "race_10k_sec", mi: 6.214 },
  { metric: "race_half_sec", mi: 13.109 },
  { metric: "race_full_sec", mi: 26.219 },
];

/** Current best per metric. */
export function bestRecords(records: PersonalRecord[]): Map<RecordMetric, number> {
  const best = new Map<RecordMetric, number>();
  for (const r of records) {
    const cur = best.get(r.metric);
    const better = cur === undefined || (LOWER_IS_BETTER.has(r.metric) ? r.value < cur : r.value > cur);
    if (better) best.set(r.metric, r.value);
  }
  return best;
}

/** Records the log beats: lift 1RMs (tested on single-rep test sets, else Epley), pull-up reps, longest run, race times. */
export function recordsFromLog(log: SessionLogDraft, planned: PlannedSession | null, records: PersonalRecord[]): PersonalRecordDraft[] {
  const best = bestRecords(records);
  const out: PersonalRecordDraft[] = [];
  const consider = (metric: RecordMetric, value: number, source: PersonalRecordDraft["source"]) => {
    const cur = best.get(metric);
    const beats = cur === undefined || (LOWER_IS_BETTER.has(metric) ? value < cur : value > cur);
    if (!beats) return;
    const existing = out.findIndex((r) => r.metric === metric);
    if (existing >= 0) out.splice(existing, 1);
    out.push({ metric, value, date: log.date, source });
    best.set(metric, value);
  };
  const plannedItem = (movement: string): Extract<PlannedItem, { type: "strength" }> | undefined =>
    planned?.items.find((i): i is Extract<PlannedItem, { type: "strength" }> => i.type === "strength" && i.movement === movement);

  for (const item of log.items) {
    if (item.type === "strength" && item.movement) {
      if (item.movement === "pullup") {
        const reps = Math.max(...item.sets.map((s) => s.reps));
        consider("pullup_max_reps", reps, plannedItem("pullup")?.isTest ? "tested" : "estimated");
        continue;
      }
      if (!LIFTS.includes(item.movement)) continue;
      const isTest = plannedItem(item.movement)?.isTest ?? false;
      // Tested singles first so they win a tie with an estimate.
      const candidates = item.sets
        .filter((s): s is { weightLb: number; reps: number } => s.weightLb !== null && s.weightLb > 0)
        .map((s) =>
          isTest && s.reps === 1
            ? { value: s.weightLb, source: "tested" as const }
            : { value: Math.round(estimate1RM(s.weightLb, s.reps) * 2) / 2, source: "estimated" as const },
        )
        .sort((a, b) => b.value - a.value || (a.source === "tested" ? -1 : 1));
      if (candidates[0]) consider(`${item.movement}_1rm`, candidates[0].value, candidates[0].source);
    } else if (item.type === "run") {
      consider("longest_run_mi", item.distanceMi, "tested");
      if (item.runType === "race" && item.durationSec) {
        const race = RACES.find((r) => Math.abs(item.distanceMi - r.mi) / r.mi < 0.03);
        if (race) consider(race.metric, item.durationSec, "tested");
      }
    }
  }
  return out;
}

const METRIC_LABEL: Record<RecordMetric, string> = {
  bench_1rm: "Bench 1RM",
  squat_1rm: "Squat 1RM",
  deadlift_1rm: "Deadlift 1RM",
  ohp_1rm: "OHP 1RM",
  pullup_max_reps: "Pull-ups",
  longest_run_mi: "Longest run",
  race_5k_sec: "5K",
  race_10k_sec: "10K",
  race_half_sec: "Half marathon",
  race_full_sec: "Marathon",
  weekly_mileage_mi: "Weekly mileage",
};

function formatDuration(sec: number): string {
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

function recordLabel(metric: RecordMetric, value: number): string {
  const label = METRIC_LABEL[metric];
  if (metric.endsWith("_1rm")) return `${label} ${value} lb`;
  if (metric === "pullup_max_reps") return `${label} ${value} reps`;
  if (metric.startsWith("race_")) return `${label} ${formatDuration(value)}`;
  return `${label} ${value} mi`;
}

// ---------------------------------------------------------------- time off

async function applyTimeOff(db: Db, entries: TimeOffDraft[], today: IsoDate): Promise<ApplyResult> {
  const saved = await repo.addTimeOff(db, entries);
  const effects = saved.map((t) => `Time off ${t.start} → ${t.end} (${t.kind})`);
  const affected = planWindow(today).find((weekStart) => {
    const weekEnd = addDays(weekStart, 6);
    return saved.some((t) => t.start <= weekEnd && t.end >= weekStart);
  });
  if (affected) effects.push(await replanAfterWrite(db, affected, "time off", today));
  return { effects };
}

// ---------------------------------------------------------------- change_week

const WEEKDAY = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** A rest day, used when a change removes a session or a week has no plan yet. */
export function restSession(date: IsoDate): PlannedSessionDraft {
  return { date, kind: "rest", title: "Rest", items: [], note: null, critical: false };
}

async function applyChangeWeek(
  db: Db,
  weekStartInput: IsoDate,
  changes: Extract<Proposal, { type: "change_week" }>["changes"],
): Promise<ApplyResult> {
  const weekStart = weekStartOf(weekStartInput);
  const dates = weekDates(weekStart);
  const outside = changes.find((c) => !dates.includes(c.date));
  if (outside) throw new ApplyError(`${outside.date} is not in the week of ${weekStart}`);

  const live = await repo.getWeekPlan(db, weekStart);
  const byDate = new Map(changes.map((c) => [c.date, c.after ?? restSession(c.date)]));
  const sessions: Array<PlannedSession | PlannedSessionDraft> = dates.flatMap((date) => {
    const changed = byDate.get(date);
    if (changed) return [changed];
    const existing = live?.sessions.filter((s) => s.date === date) ?? [];
    return existing.length ? existing : [restSession(date)];
  });

  const saved = await repo.saveWeekPlan(
    db,
    { weekStart, isDeload: live?.isDeload ?? false, summary: live?.summary ?? "", sessions },
    "chat_change",
  );
  const detail = changes
    .map((c) => `${WEEKDAY[weekdayOf(c.date) - 1]} → ${c.after?.title ?? "Rest"}`)
    .join(", ");
  return { effects: [`Week ${saved.weekNumber} updated (v${saved.version}): ${detail}`] };
}

// ---------------------------------------------------------------- change_goals

async function applyChangeGoals(
  db: Db,
  changes: Extract<Proposal, { type: "change_goals" }>["changes"],
  today: IsoDate,
): Promise<ApplyResult> {
  const effects: string[] = [];
  const summary: string[] = [];
  for (const c of changes) {
    if (c.op === "add") {
      if (!c.goal) throw new ApplyError("A new goal needs its details");
      const g = await repo.addGoal(db, c.goal, c.reason);
      effects.push(`Added goal: ${g.label} ${g.target} ${g.unit}`);
      summary.push(`add ${g.label} ${g.target}`);
      continue;
    }
    if (!c.goalId) throw new ApplyError(`Goal ${c.op} needs a goalId`);
    const old = await repo.getGoal(db, c.goalId);
    if (!old || old.status !== "active") throw new ApplyError(`Goal ${c.goalId} is not an active goal`, 409);
    if (c.op === "update") {
      if (!c.goal) throw new ApplyError("A goal update needs the new details");
      const g = await repo.updateGoal(db, c.goalId, c.goal, c.reason);
      effects.push(`Updated goal: ${g.label} ${old.target} → ${g.target} ${g.unit}`);
      summary.push(`${g.label} ${old.target} → ${g.target}`);
    } else {
      await repo.dropGoal(db, c.goalId, c.reason);
      effects.push(`Dropped goal: ${old.label}`);
      summary.push(`drop ${old.label}`);
    }
  }
  effects.push(await replanAfterWrite(db, today, `goal change: ${summary.join("; ")}`, today));
  return { effects };
}

/**
 * Replans from the week of `from` through the end of the window, keeping days before today,
 * after a write that already landed; a coach failure becomes an effect line, not an error.
 */
async function replanAfterWrite(db: Db, from: IsoDate, reason: string, today: IsoDate): Promise<string> {
  try {
    return replannedLine(await replanWeeks(db, from, { reason, source: "on_demand", today, keepBefore: today }));
  } catch (e) {
    if (e instanceof CoachUnavailableError) return `Couldn't replan week of ${weekStartOf(from)} yet (${e.message}). Ask me to replan later.`;
    throw e;
  }
}

/** "Week 11 replanned (v2)" for one week, "Weeks 11–13 replanned" for a block. */
function replannedLine(plans: WeekPlan[]): string {
  const [first, last] = [plans[0], plans[plans.length - 1]];
  if (plans.length === 1) return `Week ${first.weekNumber} replanned (v${first.version})`;
  // Week numbers restart each quarter, so a block across quarters names its dates instead.
  const contiguous = last.weekNumber - first.weekNumber === plans.length - 1;
  return contiguous
    ? `Weeks ${first.weekNumber}–${last.weekNumber} replanned`
    : `Weeks of ${first.weekStart} to ${last.weekStart} replanned`;
}

// ---------------------------------------------------------------- replan

type MergedWeek = Omit<WeekPlanDraft, "sessions"> & { sessions: Array<PlannedSession | PlannedSessionDraft> };

/** A merged draft in the shape validateWeekPlan expects for earlier weeks. */
function asProjectedPlan(week: MergedWeek, source: PlanSource): WeekPlan {
  return {
    ...week,
    id: `projected:${week.weekStart}`,
    quarter: trainingQuarterOf(week.weekStart),
    weekNumber: weekNumberInQuarter(week.weekStart),
    version: 0,
    source,
    createdAt: "",
    sessions: week.sessions.map((s) =>
      "id" in s ? s : { ...s, id: `projected:${s.date}:${s.title}`, status: "planned" as const, logId: null },
    ),
  };
}

/**
 * Regenerates every week from `from` through `through` (default: the end of the planning window
 * for `today`, or just `from` when it lies past the window) in one coach call, then saves each week
 * as a new version, oldest first.
 * Days before `keepBefore` keep their existing sessions (already happened or logged).
 * Sessions that already carry a log are kept too, whatever their date.
 * Each week is validated against the stored weeks before the block plus the block's earlier drafts.
 */
export async function replanWeeks(
  db: Db,
  fromInput: IsoDate,
  opts: { reason: string; source: PlanSource; today: IsoDate; keepBefore?: IsoDate; through?: IsoDate },
): Promise<WeekPlan[]> {
  const from = weekStartOf(fromInput);
  const windowEnd = planWindow(opts.today)[PLAN_HORIZON_WEEKS - 1];
  const through = weekStartOf(opts.through ?? windowEnd);
  const last = through > from ? through : from;
  const weekStarts: IsoDate[] = [];
  for (let w = from; w <= last; w = addDays(w, 7)) weekStarts.push(w);
  const blockEnd = addDays(weekStarts[weekStarts.length - 1], 6);

  const [context, existingPlans, settings] = await Promise.all([
    repo.buildCoachContext(db, opts.today),
    repo.listWeekPlans(db, from, blockEnd),
    repo.getSettings(db),
  ]);
  const { guardrails } = settings;
  const lookback = Math.max(guardrails.deloadEveryWeeks, 1) * 7;
  const [storedBeforeAsc, lastReview, records, logs, timeOff] = await Promise.all([
    repo.listWeekPlans(db, addDays(from, -lookback), addDays(from, -1)),
    repo.reviewWeekAt(db, addDays(from, -7), opts.today),
    repo.listRecords(db),
    repo.listLogs(db, addDays(from, -42), blockEnd),
    repo.listTimeOff(db, addDays(from, -28), addDays(blockEnd, 28)),
  ]);
  const storedBefore = [...storedBeforeAsc].reverse();

  const weeks = weekStarts.map((weekStart) => {
    const weekEnd = addDays(weekStart, 6);
    const existing = existingPlans.find((p) => p.weekStart === weekStart);
    const kept = (existing?.sessions ?? []).filter((s) => (opts.keepBefore && s.date < opts.keepBefore) || s.logId !== null);
    const keptDates = new Set(kept.map((s) => s.date));
    // Past days with nothing planned before (a plan started mid-week) are not "missed": they predate the plan.
    const beforePlan = (s: PlannedSessionDraft): PlannedSessionDraft =>
      opts.keepBefore && s.date < opts.keepBefore
        ? { date: s.date, kind: "rest", title: "Not planned", items: [], note: "Before this plan started.", critical: false }
        : s;
    const merge = (draft: WeekPlanDraft): MergedWeek => ({
      ...draft,
      sessions: [
        ...kept,
        ...draft.sessions.filter((s) => !keptDates.has(s.date) && s.date >= weekStart && s.date <= weekEnd).map(beforePlan),
      ],
    });
    return { weekStart, keptDates, merge };
  });

  const violationsOf = (drafts: WeekPlanDraft[]): PlanViolation[] => {
    const merged = drafts.map((d, k) => weeks[k].merge(d));
    return merged.flatMap((draft, k) => {
      const earlierDrafts = merged.slice(0, k).reverse().map((w) => asProjectedPlan(w, opts.source));
      return validateWeekPlan({
        draft,
        previousWeeks: [...earlierDrafts, ...storedBefore],
        lastReview: k === 0 ? lastReview : null,
        records,
        logs,
        timeOff,
        guardrails,
        goals: context.goals,
      })
        .filter((v) => !(v.date && weeks[k].keptDates.has(v.date)))
        .map((v) => ({ ...v, weekStart: draft.weekStart }));
    });
  };

  const keptDates = weeks.flatMap((w) => [...w.keptDates]).sort();
  const keepNote = keptDates.length ? ` These days are already fixed and will be kept as they are: ${keptDates.join(", ")}.` : "";
  const generated = await callCoach(() =>
    generateWeekPlans({ weekStarts, reason: opts.reason + keepNote, context, validate: violationsOf }),
  );
  const violations = violationsOf(generated.drafts);

  const saved: WeekPlan[] = [];
  for (const [k, draft] of generated.drafts.entries()) {
    const own = violations.filter((v) => v.weekStart === draft.weekStart);
    const flagged = own.length ? ` (Some limits flagged: ${own.map((v) => v.message).join("; ")})` : "";
    const merged = weeks[k].merge(draft);
    saved.push(await repo.saveWeekPlan(db, { ...merged, summary: draft.summary + flagged }, opts.source));
  }
  return saved;
}
