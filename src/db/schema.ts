// Postgres schema (Supabase in production, PGlite locally). Nested structures are
// jsonb typed with the domain types; this is a single-user app, so documents are small.
// Numbers are double precision: float4 turns 182.3 lb into 182.300003.
import { boolean, doublePrecision, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import type {
  GoalDraft,
  GoalKind,
  GoalStatus,
  GoalUnit,
  LoggedItem,
  PersonalRecordDraft,
  PlannedSession,
  PlanSource,
  Proposal,
  ProposalStatus,
  RecordMetric,
  Settings,
  TimeOffDraft,
} from "@/domain/types";

const id = () => text("id").primaryKey();
const createdAt = () => timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow();

/** Single row, id = "me". */
export const settings = pgTable("settings", {
  id: text("id").primaryKey(),
  data: jsonb("data").$type<Settings>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
});

export const goals = pgTable(
  "goals",
  {
    id: id(),
    quarter: text("quarter").notNull(),
    kind: text("kind").$type<GoalKind>().notNull(),
    label: text("label").notNull(),
    lift: text("lift").$type<GoalDraft["lift"]>(),
    raceDistanceMi: doublePrecision("race_distance_mi"),
    baseline: doublePrecision("baseline"),
    target: doublePrecision("target").notNull(),
    unit: text("unit").$type<GoalUnit>().notNull(),
    direction: text("direction").$type<"up" | "down">().notNull(),
    status: text("status").$type<GoalStatus>().notNull(),
    result: doublePrecision("result"),
    createdAt: createdAt(),
  },
  (t) => [index("goals_quarter_idx").on(t.quarter)],
);

export const goalChanges = pgTable("goal_changes", {
  id: id(),
  goalId: text("goal_id").notNull(),
  at: createdAt(),
  op: text("op").$type<"add" | "update" | "drop">().notNull(),
  before: jsonb("before").$type<GoalDraft | null>(),
  after: jsonb("after").$type<GoalDraft | null>(),
  reason: text("reason").notNull(),
});

export const personalRecords = pgTable("personal_records", {
  id: id(),
  metric: text("metric").$type<RecordMetric>().notNull(),
  value: doublePrecision("value").notNull(),
  date: text("date").notNull(),
  source: text("source").$type<PersonalRecordDraft["source"]>().notNull(),
});

/** Every change to a week writes a new version; the highest version per week is live. */
export const weekPlans = pgTable(
  "week_plans",
  {
    id: id(),
    weekStart: text("week_start").notNull(),
    quarter: text("quarter").notNull(),
    weekNumber: integer("week_number").notNull(),
    version: integer("version").notNull(),
    source: text("source").$type<PlanSource>().notNull(),
    isDeload: boolean("is_deload").notNull(),
    summary: text("summary").notNull(),
    sessions: jsonb("sessions").$type<PlannedSession[]>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("week_plans_week_version_idx").on(t.weekStart, t.version)],
);

export const sessionLogs = pgTable(
  "session_logs",
  {
    id: id(),
    date: text("date").notNull(),
    plannedSessionId: text("planned_session_id"),
    title: text("title").notNull(),
    items: jsonb("items").$type<LoggedItem[]>().notNull(),
    notes: text("notes"),
    rawText: text("raw_text").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("session_logs_date_idx").on(t.date)],
);

export const weightEntries = pgTable(
  "weight_entries",
  {
    id: id(),
    date: text("date").notNull(),
    weightLb: doublePrecision("weight_lb").notNull(),
  },
  // One entry per date; upsertWeight relies on this for ON CONFLICT.
  (t) => [uniqueIndex("weight_entries_date_idx").on(t.date)],
);

export const timeOff = pgTable("time_off", {
  id: id(),
  start: text("start").notNull(),
  end: text("end").notNull(),
  kind: text("kind").$type<TimeOffDraft["kind"]>().notNull(),
  note: text("note"),
});

export const chatMessages = pgTable(
  "chat_messages",
  {
    id: id(),
    role: text("role").$type<"user" | "assistant">().notNull(),
    text: text("text").notNull(),
    proposal: jsonb("proposal").$type<Proposal | null>(),
    proposalStatus: text("proposal_status").$type<ProposalStatus | null>(),
    createdAt: createdAt(),
  },
  (t) => [index("chat_messages_created_idx").on(t.createdAt)],
);
