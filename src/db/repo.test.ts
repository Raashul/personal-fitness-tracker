import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, type GoalDraft, type PlannedSessionDraft, type WeekPlanDraft } from "@/domain/types";
import { weekDates } from "@/lib/dates";
import { createDb, type Db } from "./client";
import * as repo from "./repo";

let db: Db;
beforeEach(async () => {
  db = await createDb({ memory: true });
});

const rest = (date: string): PlannedSessionDraft => ({ date, kind: "rest", title: "Rest", items: [], note: null, critical: false });
const bench = (date: string, weightLb: number): PlannedSessionDraft => ({
  date,
  kind: "strength",
  title: "Chest + Tri",
  items: [{ type: "strength", exercise: "Bench press", movement: "bench", sets: [{ weightLb, reps: 5 }], isTest: false }],
  note: null,
  critical: false,
});
const week = (weekStart: string, firstDayWeight = 185): WeekPlanDraft => ({
  weekStart,
  isDeload: false,
  summary: "Base week",
  sessions: weekDates(weekStart).map((d, i) => (i === 0 ? bench(d, firstDayWeight) : rest(d))),
});
const benchGoal: GoalDraft = {
  quarter: "2027-Q1",
  kind: "lift_1rm",
  label: "Bench 1RM",
  lift: "bench",
  raceDistanceMi: null,
  baseline: 215,
  target: 235,
  unit: "lb",
  direction: "up",
};

describe("settings", () => {
  it("returns and stores defaults when missing, then round-trips", async () => {
    expect(await repo.getSettings(db)).toEqual(DEFAULT_SETTINGS);
    const changed = { ...DEFAULT_SETTINGS, timezone: "Europe/London" };
    await repo.saveSettings(db, changed);
    expect(await repo.getSettings(db)).toEqual(changed);
  });
});

describe("chat", () => {
  it("keeps order, marks proposals pending, and transitions only from the expected status", async () => {
    const u = await repo.addMessage(db, { role: "user", text: "182 this morning", proposal: null });
    const a = await repo.addMessage(db, {
      role: "assistant",
      text: "Log it?",
      proposal: { type: "log_weight", entry: { date: "2026-12-12", weightLb: 182.3 } },
    });
    expect(a.proposalStatus).toBe("pending");
    expect(u.proposalStatus).toBeNull();
    expect((await repo.listMessages(db)).map((m) => m.id)).toEqual([u.id, a.id]);
    expect(await repo.listMessages(db, { limit: 1 })).toHaveLength(1);
    expect((await repo.listMessages(db, { before: a.createdAt })).map((m) => m.id)).toEqual([u.id]);

    expect((await repo.transitionProposal(db, a.id, "pending", "applied"))?.proposalStatus).toBe("applied");
    expect(await repo.transitionProposal(db, a.id, "pending", "dismissed")).toBeNull();
    expect((await repo.getMessage(db, a.id))?.proposalStatus).toBe("applied");
  });

  it("a newer proposal of the same type supersedes the pending one", async () => {
    const proposal = (weightLb: number) => ({ type: "log_weight" as const, entry: { date: "2026-12-12", weightLb } });
    const first = await repo.addMessage(db, { role: "assistant", text: "a", proposal: proposal(182) });
    const second = await repo.addMessage(db, { role: "assistant", text: "b", proposal: proposal(181) });
    await repo.supersedePendingProposals(db, second);
    expect((await repo.getMessage(db, first.id))?.proposalStatus).toBe("dismissed");
    expect((await repo.getMessage(db, second.id))?.proposalStatus).toBe("pending");
  });
});

describe("week plans", () => {
  it("versions per week, fills ids/status, computes quarter and week number", async () => {
    const v1 = await repo.saveWeekPlan(db, week("2027-01-03"), "initial");
    expect(v1).toMatchObject({ version: 1, quarter: "2027-Q1", weekNumber: 1, source: "initial" });
    expect(v1.sessions).toHaveLength(7);
    expect(v1.sessions.every((s) => s.id && s.status === "planned" && s.logId === null)).toBe(true);

    // Same date + title keeps the id (and its status); a changed day gets a new one.
    const draft = week("2027-01-03");
    draft.sessions[1] = { ...bench("2027-01-04", 190), title: "Extra bench" };
    const v2 = await repo.saveWeekPlan(db, draft, "chat_change");
    expect(v2.version).toBe(2);
    expect(v2.sessions[0].id).toBe(v1.sessions[0].id);
    expect(v2.sessions[1].id).not.toBe(v1.sessions[1].id);

    await repo.saveWeekPlan(db, week("2027-01-10"), "weekly");
    expect((await repo.getWeekPlan(db, "2027-01-03"))?.version).toBe(2);
    const live = await repo.listWeekPlans(db, "2026-12-31", "2027-01-30");
    expect(live.map((p) => [p.weekStart, p.version])).toEqual([
      ["2027-01-03", 2],
      ["2027-01-10", 1],
    ]);
    expect(await repo.listWeekPlanVersions(db, "2027-01-03")).toHaveLength(2);
    expect(await repo.getWeekPlan(db, "2027-01-31")).toBeNull();
  });
});

describe("goals", () => {
  it("closes a goal as achieved or missed by its result, keeping the result", async () => {
    const hit = await repo.addGoal(db, benchGoal, "Q1 goals");
    const short = await repo.addGoal(db, { ...benchGoal, label: "Squat 1RM", lift: "squat", baseline: null, target: 200 }, "Q1 goals");
    expect(await repo.closeGoal(db, hit.id, 235)).toMatchObject({ status: "achieved", result: 235 });
    expect(await repo.closeGoal(db, short.id, 195)).toMatchObject({ status: "missed", result: 195, baseline: null });
    expect(await repo.listGoals(db)).toEqual([]);
  });

  it("a down goal is achieved at or under its target", async () => {
    const g = await repo.addGoal(db, { ...benchGoal, kind: "race_time", lift: null, raceDistanceMi: 13.1, baseline: 6600, target: 6300, unit: "sec", direction: "down" }, "sub 1:45");
    expect((await repo.closeGoal(db, g.id, 6290)).status).toBe("achieved");
  });

  it("update marks the old goal replaced, inserts the new one, and records the change", async () => {
    const g = await repo.addGoal(db, benchGoal, "Q1: bench 235");
    const updated = await repo.updateGoal(db, g.id, { ...benchGoal, target: 225 }, "hurt my shoulder");
    expect(updated.status).toBe("active");
    expect(updated.target).toBe(225);

    expect((await repo.listGoals(db)).map((x) => x.id)).toEqual([updated.id]);
    const all = await repo.listGoals(db, { quarter: "2027-Q1", includeInactive: true });
    expect(all.find((x) => x.id === g.id)?.status).toBe("replaced");

    const changes = await repo.listGoalChanges(db, { quarter: "2027-Q1" });
    expect(changes.map((c) => c.op)).toEqual(["update", "add"]);
    expect(changes[0]).toMatchObject({ reason: "hurt my shoulder", before: { target: 235 }, after: { target: 225 } });

    await repo.dropGoal(db, updated.id, "not this quarter");
    expect(await repo.listGoals(db)).toEqual([]);
    expect((await repo.listGoalChanges(db, { limit: 1 }))[0]).toMatchObject({ op: "drop", after: null });
  });
});

describe("logs, records, weight, time off", () => {
  it("round-trips", async () => {
    const log = await repo.addLog(db, {
      date: "2027-01-03",
      plannedSessionId: null,
      title: "Chest + Tri",
      items: [{ type: "strength", exercise: "Bench press", movement: "bench", sets: [{ weightLb: 185, reps: 5 }] }],
      notes: null,
      rawText: "bench 185x5",
    });
    expect(await repo.listLogs(db, "2027-01-03", "2027-01-09")).toEqual([log]);

    await repo.addRecords(db, [{ metric: "bench_1rm", value: 215, date: "2026-11-30", source: "entered" }]);
    expect((await repo.listRecords(db))[0]).toMatchObject({ metric: "bench_1rm", value: 215 });

    await repo.upsertWeight(db, { date: "2026-12-12", weightLb: 182.3 });
    await repo.upsertWeight(db, { date: "2026-12-12", weightLb: 181.9 });
    const weights = await repo.listWeights(db, "2026-11-30", "2026-12-30");
    expect(weights.map((w) => w.weightLb)).toEqual([181.9]);

    await repo.addTimeOff(db, [{ start: "2026-12-21", end: "2026-12-27", kind: "holiday", note: null }]);
    expect(await repo.listTimeOff(db, "2026-12-27", "2027-01-02")).toHaveLength(1);
    expect(await repo.listTimeOff(db, "2026-12-28", "2027-01-02")).toHaveLength(0);
  });
});

describe("buildCoachContext", () => {
  it("assembles goals, plan, last week's review and assessments", async () => {
    await repo.addGoal(db, benchGoal, "Q1 goals");
    await repo.saveWeekPlan(db, week("2027-01-03"), "initial");
    await repo.saveWeekPlan(db, week("2027-01-10"), "weekly");
    const ctx = await repo.buildCoachContext(db, "2027-01-12");
    expect(ctx).toMatchObject({ today: "2027-01-12", quarter: "2027-Q1", weekNumber: 2 });
    expect(ctx.currentWeek?.weekStart).toBe("2027-01-10");
    expect(ctx.upcomingWeeks).toEqual([]);
    expect(ctx.goals).toHaveLength(1);
    expect(ctx.assessments).toHaveLength(1);
    expect(ctx.lastWeekReview?.weekStart).toBe("2027-01-03");
    expect(ctx.lastWeekReview?.missedSessionIds).toHaveLength(1); // Sunday bench, never logged
  });

  it("returns the planned weeks after this one inside the 3-week window, oldest first", async () => {
    for (const ws of ["2027-01-31", "2027-01-17", "2027-01-24"]) await repo.saveWeekPlan(db, week(ws), "weekly");
    await repo.saveWeekPlan(db, week("2027-01-24", 195), "chat_change");
    const ctx = await repo.buildCoachContext(db, "2027-01-12");
    expect(ctx.upcomingWeeks.map((w) => [w.weekStart, w.version])).toEqual([
      ["2027-01-17", 1],
      ["2027-01-24", 2],
    ]);
  });
});
