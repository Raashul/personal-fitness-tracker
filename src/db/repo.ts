// CONTRACT — data access. The only module that touches the database tables.
// Owner: data/server worker. Keep these exported signatures; add helpers as needed.
// Every function takes the Db explicitly so tests can pass an in-memory one.
import "server-only";
import { and, asc, desc, eq, gte, inArray, lt, lte } from "drizzle-orm";
import { z } from "zod";
import {
  DEFAULT_SETTINGS,
  GoalDraft as GoalDraftSchema,
  LoggedItem as LoggedItemSchema,
  PlannedSession as PlannedSessionSchema,
  PlannedSessionDraft as PlannedSessionDraftSchema,
  Proposal as ProposalSchema,
  Settings as SettingsSchema,
} from "@/domain/types";
import type {
  ChatMessage,
  CoachContext,
  Goal,
  GoalChange,
  GoalDraft,
  IsoDate,
  PersonalRecord,
  PersonalRecordDraft,
  PlannedSession,
  PlannedSessionDraft,
  PlanSource,
  Proposal,
  ProposalStatus,
  QuarterId,
  SessionLog,
  SessionLogDraft,
  Settings,
  TimeOff,
  TimeOffDraft,
  WeekPlan,
  WeekPlanDraft,
  WeekReview,
  WeightEntry,
  WeightEntryDraft,
} from "@/domain/types";
import { addDays, PLAN_HORIZON_WEEKS, trainingQuarterOf, weekNumberInQuarter, weekStartOf } from "@/lib/dates";
import { assessGoals, reviewWeek } from "@/lib/plan";
import type { Db } from "./client";
import * as t from "./schema";

const SETTINGS_ID = "me";
const uuid = () => crypto.randomUUID();
/** Postgres returns "2026-12-13 10:00:00.123+00"; the domain uses ISO strings. */
const iso = (ts: string) => new Date(ts).toISOString();

// ---------------------------------------------------------------- settings

export async function getSettings(db: Db): Promise<Settings> {
  const [row] = await db.select().from(t.settings).where(eq(t.settings.id, SETTINGS_ID));
  if (row) return row.data;
  await db.insert(t.settings).values({ id: SETTINGS_ID, data: DEFAULT_SETTINGS }).onConflictDoNothing();
  return DEFAULT_SETTINGS;
}

export async function saveSettings(db: Db, s: Settings): Promise<void> {
  const data = SettingsSchema.parse(s);
  await db
    .insert(t.settings)
    .values({ id: SETTINGS_ID, data })
    .onConflictDoUpdate({ target: t.settings.id, set: { data, updatedAt: new Date().toISOString() } });
}

// ---------------------------------------------------------------- chat

type MessageRow = typeof t.chatMessages.$inferSelect;
const toMessage = (r: MessageRow): ChatMessage => ({
  id: r.id,
  role: r.role,
  text: r.text,
  proposal: r.proposal ?? null,
  proposalStatus: r.proposalStatus ?? null,
  createdAt: iso(r.createdAt),
});

/** Oldest first. `limit` keeps the most recent messages (before `before`, when given). */
export async function listMessages(db: Db, opts?: { limit?: number; before?: string }): Promise<ChatMessage[]> {
  const rows = await db
    .select()
    .from(t.chatMessages)
    .where(opts?.before ? lt(t.chatMessages.createdAt, opts.before) : undefined)
    .orderBy(desc(t.chatMessages.createdAt))
    .limit(opts?.limit ?? 50);
  return rows.reverse().map(toMessage);
}

export async function getMessage(db: Db, id: string): Promise<ChatMessage | null> {
  const [row] = await db.select().from(t.chatMessages).where(eq(t.chatMessages.id, id));
  return row ? toMessage(row) : null;
}

export async function addMessage(db: Db, m: { role: "user" | "assistant"; text: string; proposal: Proposal | null }): Promise<ChatMessage> {
  const proposal = m.proposal ? ProposalSchema.parse(m.proposal) : null;
  // Strictly increasing timestamps keep the order stable when two messages land in the same millisecond.
  const [last] = await db
    .select({ createdAt: t.chatMessages.createdAt })
    .from(t.chatMessages)
    .orderBy(desc(t.chatMessages.createdAt))
    .limit(1);
  let at = Date.now();
  if (last) at = Math.max(at, new Date(last.createdAt).getTime() + 1);
  const [row] = await db
    .insert(t.chatMessages)
    .values({
      id: uuid(),
      role: m.role,
      text: m.text,
      proposal,
      proposalStatus: proposal ? "pending" : null,
      createdAt: new Date(at).toISOString(),
    })
    .returning();
  return toMessage(row);
}

export async function setProposalStatus(db: Db, id: string, status: ProposalStatus): Promise<ChatMessage> {
  const [row] = await db.update(t.chatMessages).set({ proposalStatus: status }).where(eq(t.chatMessages.id, id)).returning();
  if (!row) throw new Error(`Message ${id} not found`);
  return toMessage(row);
}

/**
 * Moves a proposal from one status to another only if it is currently `from`.
 * Returns null when it was not (already applied, dismissed, or no proposal).
 */
export async function transitionProposal(db: Db, id: string, from: ProposalStatus, to: ProposalStatus): Promise<ChatMessage | null> {
  const [row] = await db
    .update(t.chatMessages)
    .set({ proposalStatus: to })
    .where(and(eq(t.chatMessages.id, id), eq(t.chatMessages.proposalStatus, from)))
    .returning();
  return row ? toMessage(row) : null;
}

/** Marks other pending proposals of the same type dismissed: a newer card ("fix it in chat") supersedes them. */
export async function supersedePendingProposals(db: Db, keep: ChatMessage): Promise<void> {
  if (!keep.proposal) return;
  const pending = await db.select().from(t.chatMessages).where(eq(t.chatMessages.proposalStatus, "pending"));
  const ids = pending.filter((p) => p.id !== keep.id && p.proposal?.type === keep.proposal?.type).map((p) => p.id);
  if (ids.length) await db.update(t.chatMessages).set({ proposalStatus: "dismissed" }).where(inArray(t.chatMessages.id, ids));
}

// ---------------------------------------------------------------- plans

type PlanRow = typeof t.weekPlans.$inferSelect;
const toPlan = (r: PlanRow): WeekPlan => ({
  id: r.id,
  weekStart: r.weekStart,
  quarter: r.quarter,
  weekNumber: r.weekNumber,
  version: r.version,
  source: r.source,
  isDeload: r.isDeload,
  summary: r.summary,
  sessions: r.sessions,
  createdAt: iso(r.createdAt),
});

/** Live (highest version) plan for the week, or null. */
export async function getWeekPlan(db: Db, weekStart: IsoDate): Promise<WeekPlan | null> {
  const [row] = await db
    .select()
    .from(t.weekPlans)
    .where(eq(t.weekPlans.weekStart, weekStart))
    .orderBy(desc(t.weekPlans.version))
    .limit(1);
  return row ? toPlan(row) : null;
}

/** Live plans for weeks in [from, to], oldest first. */
export async function listWeekPlans(db: Db, from: IsoDate, to: IsoDate): Promise<WeekPlan[]> {
  const rows = await db
    .select()
    .from(t.weekPlans)
    .where(and(gte(t.weekPlans.weekStart, from), lte(t.weekPlans.weekStart, to)))
    .orderBy(asc(t.weekPlans.weekStart), desc(t.weekPlans.version));
  const live = new Map<string, PlanRow>();
  for (const r of rows) if (!live.has(r.weekStart)) live.set(r.weekStart, r);
  return [...live.values()].map(toPlan);
}

/** Every version of one week, newest first (history view). */
export async function listWeekPlanVersions(db: Db, weekStart: IsoDate): Promise<WeekPlan[]> {
  const rows = await db.select().from(t.weekPlans).where(eq(t.weekPlans.weekStart, weekStart)).orderBy(desc(t.weekPlans.version));
  return rows.map(toPlan);
}

const SessionInput = z.union([PlannedSessionSchema, PlannedSessionDraftSchema]);

function isUniqueViolation(e: unknown): boolean {
  const err = e as { code?: string; cause?: { code?: string } };
  return err?.code === "23505" || err?.cause?.code === "23505";
}

/**
 * Writes a new version. Session ids are kept when `sessions` already carry them (same date + title), else generated.
 * A session without an id inherits id/status/logId from the live version's session with the same date and title,
 * so regenerating an unchanged day does not lose its log link.
 */
export async function saveWeekPlan(
  db: Db,
  draft: Omit<WeekPlanDraft, "sessions"> & { sessions: Array<PlannedSession | PlannedSessionDraft> },
  source: PlanSource,
): Promise<WeekPlan> {
  const weekStart = weekStartOf(draft.weekStart);
  for (let attempt = 0; ; attempt++) {
    const live = await getWeekPlan(db, weekStart);
    const sessions: PlannedSession[] = draft.sessions
      .map((s) => SessionInput.parse(s))
      .map((s) => {
        if ("id" in s) return s;
        const prior = live?.sessions.find((p) => p.date === s.date && p.title === s.title);
        return { ...s, id: prior?.id ?? uuid(), status: prior?.status ?? "planned", logId: prior?.logId ?? null };
      })
      .sort((a, b) => a.date.localeCompare(b.date));
    try {
      const [row] = await db
        .insert(t.weekPlans)
        .values({
          id: uuid(),
          weekStart,
          quarter: trainingQuarterOf(weekStart),
          weekNumber: weekNumberInQuarter(weekStart),
          version: (live?.version ?? 0) + 1,
          source,
          isDeload: draft.isDeload,
          summary: draft.summary,
          sessions,
        })
        .returning();
      return toPlan(row);
    } catch (e) {
      // Two writers raced for the same version number: re-read and retry.
      if (attempt < 3 && isUniqueViolation(e)) continue;
      throw e;
    }
  }
}

// ---------------------------------------------------------------- logs

type LogRow = typeof t.sessionLogs.$inferSelect;
const toLog = (r: LogRow): SessionLog => ({
  id: r.id,
  date: r.date,
  plannedSessionId: r.plannedSessionId ?? null,
  title: r.title,
  items: r.items,
  notes: r.notes ?? null,
  rawText: r.rawText,
  createdAt: iso(r.createdAt),
});

export async function listLogs(db: Db, from: IsoDate, to: IsoDate): Promise<SessionLog[]> {
  const rows = await db
    .select()
    .from(t.sessionLogs)
    .where(and(gte(t.sessionLogs.date, from), lte(t.sessionLogs.date, to)))
    .orderBy(asc(t.sessionLogs.date), asc(t.sessionLogs.createdAt));
  return rows.map(toLog);
}

export async function addLog(db: Db, log: SessionLogDraft): Promise<SessionLog> {
  const items = z.array(LoggedItemSchema).parse(log.items);
  const [row] = await db
    .insert(t.sessionLogs)
    .values({
      id: uuid(),
      date: log.date,
      plannedSessionId: log.plannedSessionId,
      title: log.title,
      items,
      notes: log.notes,
      rawText: log.rawText,
    })
    .returning();
  return toLog(row);
}

// ---------------------------------------------------------------- goals

type GoalRow = typeof t.goals.$inferSelect;
const toGoal = (r: GoalRow): Goal => ({
  id: r.id,
  quarter: r.quarter,
  kind: r.kind,
  label: r.label,
  lift: r.lift ?? null,
  raceDistanceMi: r.raceDistanceMi ?? null,
  baseline: r.baseline ?? null,
  target: r.target,
  unit: r.unit,
  direction: r.direction,
  status: r.status,
  result: r.result ?? null,
  createdAt: iso(r.createdAt),
});

const draftOf = (g: Goal): GoalDraft => ({
  quarter: g.quarter,
  kind: g.kind,
  label: g.label,
  lift: g.lift,
  raceDistanceMi: g.raceDistanceMi,
  baseline: g.baseline,
  target: g.target,
  unit: g.unit,
  direction: g.direction,
});

type GoalChangeRow = typeof t.goalChanges.$inferSelect;
const toGoalChange = (r: GoalChangeRow): GoalChange => ({
  id: r.id,
  goalId: r.goalId,
  at: iso(r.at),
  op: r.op,
  before: r.before ?? null,
  after: r.after ?? null,
  reason: r.reason,
});

/** Active goals unless includeInactive; oldest first. */
export async function listGoals(db: Db, opts?: { quarter?: QuarterId; includeInactive?: boolean }): Promise<Goal[]> {
  const rows = await db
    .select()
    .from(t.goals)
    .where(
      and(
        opts?.quarter ? eq(t.goals.quarter, opts.quarter) : undefined,
        opts?.includeInactive ? undefined : eq(t.goals.status, "active"),
      ),
    )
    .orderBy(asc(t.goals.createdAt));
  return rows.map(toGoal);
}

export async function getGoal(db: Db, id: string): Promise<Goal | null> {
  const [row] = await db.select().from(t.goals).where(eq(t.goals.id, id));
  return row ? toGoal(row) : null;
}

/** Newest first. */
export async function listGoalChanges(db: Db, opts?: { quarter?: QuarterId; limit?: number }): Promise<GoalChange[]> {
  const rows = await db.select().from(t.goalChanges).orderBy(desc(t.goalChanges.at));
  const changes = rows
    .map(toGoalChange)
    .filter((c) => !opts?.quarter || (c.after ?? c.before)?.quarter === opts.quarter);
  return opts?.limit ? changes.slice(0, opts.limit) : changes;
}

async function insertGoal(db: Db, g: GoalDraft): Promise<Goal> {
  const draft = GoalDraftSchema.parse(g);
  const [row] = await db
    .insert(t.goals)
    .values({ id: uuid(), ...draft, status: "active" })
    .returning();
  return toGoal(row);
}

async function recordGoalChange(db: Db, c: Omit<GoalChange, "id" | "at">): Promise<void> {
  await db.insert(t.goalChanges).values({ id: uuid(), ...c });
}

async function requireGoal(db: Db, goalId: string): Promise<Goal> {
  const goal = await getGoal(db, goalId);
  if (!goal) throw new Error(`Goal ${goalId} not found`);
  return goal;
}

export async function addGoal(db: Db, g: GoalDraft, reason: string): Promise<Goal> {
  const goal = await insertGoal(db, g);
  await recordGoalChange(db, { goalId: goal.id, op: "add", before: null, after: draftOf(goal), reason });
  return goal;
}

/** Marks the old goal "replaced", inserts the new one, records a GoalChange. */
export async function updateGoal(db: Db, goalId: string, g: GoalDraft, reason: string): Promise<Goal> {
  const old = await requireGoal(db, goalId);
  await db.update(t.goals).set({ status: "replaced" }).where(eq(t.goals.id, goalId));
  const goal = await insertGoal(db, g);
  // goalId points at the new goal; `before` keeps the old values.
  await recordGoalChange(db, { goalId: goal.id, op: "update", before: draftOf(old), after: draftOf(goal), reason });
  return goal;
}

export async function dropGoal(db: Db, goalId: string, reason: string): Promise<void> {
  const old = await requireGoal(db, goalId);
  await db.update(t.goals).set({ status: "dropped" }).where(eq(t.goals.id, goalId));
  await recordGoalChange(db, { goalId, op: "drop", before: draftOf(old), after: null, reason });
}

/** Closes a goal with its final value: achieved if it reached the target, else missed. */
export async function closeGoal(db: Db, goalId: string, result: number): Promise<Goal> {
  const goal = await requireGoal(db, goalId);
  const reached = goal.direction === "up" ? result >= goal.target : result <= goal.target;
  const [row] = await db
    .update(t.goals)
    .set({ status: reached ? "achieved" : "missed", result })
    .where(eq(t.goals.id, goalId))
    .returning();
  return toGoal(row);
}

// ---------------------------------------------------------------- records, weight, time off

type RecordRow = typeof t.personalRecords.$inferSelect;
const toRecord = (r: RecordRow): PersonalRecord => ({ id: r.id, metric: r.metric, value: r.value, date: r.date, source: r.source });

/** All records, oldest first (a history: the latest entry per metric is not necessarily the best). */
export async function listRecords(db: Db): Promise<PersonalRecord[]> {
  const rows = await db.select().from(t.personalRecords).orderBy(asc(t.personalRecords.date));
  return rows.map(toRecord);
}

export async function addRecords(db: Db, r: PersonalRecordDraft[]): Promise<PersonalRecord[]> {
  if (!r.length) return [];
  const rows = await db
    .insert(t.personalRecords)
    .values(r.map((x) => ({ id: uuid(), ...x })))
    .returning();
  return rows.map(toRecord);
}

type WeightRow = typeof t.weightEntries.$inferSelect;
const toWeight = (r: WeightRow): WeightEntry => ({ id: r.id, date: r.date, weightLb: r.weightLb });

export async function listWeights(db: Db, from: IsoDate, to: IsoDate): Promise<WeightEntry[]> {
  const rows = await db
    .select()
    .from(t.weightEntries)
    .where(and(gte(t.weightEntries.date, from), lte(t.weightEntries.date, to)))
    .orderBy(asc(t.weightEntries.date));
  return rows.map(toWeight);
}

/** One entry per date: a second entry for the same date replaces the first. */
export async function upsertWeight(db: Db, w: WeightEntryDraft): Promise<WeightEntry> {
  const [row] = await db
    .insert(t.weightEntries)
    .values({ id: uuid(), date: w.date, weightLb: w.weightLb })
    .onConflictDoUpdate({ target: t.weightEntries.date, set: { weightLb: w.weightLb } })
    .returning();
  return toWeight(row);
}

type TimeOffRow = typeof t.timeOff.$inferSelect;
const toTimeOff = (r: TimeOffRow): TimeOff => ({ id: r.id, start: r.start, end: r.end, kind: r.kind, note: r.note ?? null });

/** Time off overlapping [from, to], by start date. */
export async function listTimeOff(db: Db, from: IsoDate, to: IsoDate): Promise<TimeOff[]> {
  const rows = await db
    .select()
    .from(t.timeOff)
    .where(and(gte(t.timeOff.end, from), lte(t.timeOff.start, to)))
    .orderBy(asc(t.timeOff.start));
  return rows.map(toTimeOff);
}

export async function addTimeOff(db: Db, entries: TimeOffDraft[]): Promise<TimeOff[]> {
  if (!entries.length) return [];
  const rows = await db
    .insert(t.timeOff)
    .values(entries.map((x) => ({ id: uuid(), ...x })))
    .returning();
  return rows.map(toTimeOff);
}

// ---------------------------------------------------------------- composite

/**
 * Review of the week starting at weekStart, with the week before it as previousReview
 * (so repeated failures are detected). Null when that week has no plan.
 */
export async function reviewWeekAt(db: Db, weekStart: IsoDate, today: IsoDate): Promise<WeekReview | null> {
  const review = async (ws: IsoDate, previousReview: WeekReview | null) => {
    const plan = await getWeekPlan(db, ws);
    if (!plan) return null;
    const logs = await listLogs(db, ws, addDays(ws, 6));
    return reviewWeek({ plan, logs, today, previousReview });
  };
  const before = await review(addDays(weekStart, -7), null);
  return review(weekStart, before);
}

/** Everything the coach needs for one turn, including goal assessments and last week's review. */
export async function buildCoachContext(db: Db, today: IsoDate): Promise<CoachContext> {
  const weekStart = weekStartOf(today);
  const [settings, goals, goalChanges, records, recentLogs, weights, timeOff, currentWeek, upcomingWeeks, lastWeekReview] = await Promise.all([
    getSettings(db),
    listGoals(db),
    listGoalChanges(db, { limit: 20 }),
    listRecords(db),
    listLogs(db, addDays(weekStart, -42), addDays(weekStart, 6)),
    listWeights(db, addDays(today, -84), today),
    listTimeOff(db, addDays(today, -28), addDays(today, 180)),
    getWeekPlan(db, weekStart),
    listWeekPlans(db, addDays(weekStart, 7), addDays(weekStart, 7 * (PLAN_HORIZON_WEEKS - 1))),
    reviewWeekAt(db, addDays(weekStart, -7), today),
  ]);
  const assessments = assessGoals({ goals, records, logs: recentLogs, weights, timeOff, guardrails: settings.guardrails, today });
  return {
    today,
    quarter: trainingQuarterOf(weekStart),
    weekNumber: weekNumberInQuarter(weekStart),
    settings,
    goals,
    goalChanges,
    assessments,
    currentWeek,
    upcomingWeeks,
    lastWeekReview,
    recentLogs,
    records,
    weights,
    timeOff,
  };
}

