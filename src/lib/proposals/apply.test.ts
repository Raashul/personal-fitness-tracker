import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/ai", () => ({ runChatTurn: vi.fn(), generateWeekPlan: vi.fn(), followUpAfterApply: vi.fn() }));

import type { GoalDraft, PlannedSessionDraft, SessionLogDraft, WeekPlanDraft } from "@/domain/types";
import { createDb, type Db } from "@/db/client";
import * as repo from "@/db/repo";
import { generateWeekPlan } from "@/lib/ai";
import { weekDates } from "@/lib/dates";
import { applyProposal, replanWeek } from "./apply";
import { ApplyError, CoachUnavailableError } from "./errors";

const generate = vi.mocked(generateWeekPlan);
const WEEK = "2027-01-04"; // Mon, week 1 of 2027-Q1
const NEXT = "2027-01-11";

let db: Db;
beforeEach(async () => {
  db = await createDb({ memory: true });
  generate.mockReset();
});

const rest = (date: string): PlannedSessionDraft => ({ date, kind: "rest", title: "Rest", items: [], note: null, critical: false });
const chest = (date: string, isTest = false): PlannedSessionDraft => ({
  date,
  kind: "strength",
  title: "Chest + Tri",
  items: [
    {
      type: "strength",
      exercise: "Bench press",
      movement: "bench",
      sets: isTest ? [{ weightLb: 225, reps: 1 }] : [185, 185, 185].map((weightLb) => ({ weightLb, reps: 5 })),
      isTest,
    },
    { type: "accessory", exercise: "Dips", prescription: "3 × 10" },
  ],
  note: null,
  critical: isTest,
});
const run = (date: string, title: string, distanceMi: number): PlannedSessionDraft => ({
  date,
  kind: "run",
  title,
  items: [{ type: "run", runType: "long", distanceMi, paceSecPerMi: null, structure: null }],
  note: null,
  critical: false,
});
const week = (weekStart: string, opts: { isTest?: boolean } = {}): WeekPlanDraft => ({
  weekStart,
  isDeload: false,
  summary: "Base week",
  sessions: weekDates(weekStart).map((d, i) => (i === 0 ? chest(d, opts.isTest) : i === 6 ? run(d, "Run · Long", 6) : rest(d))),
});
const benchLog = (date: string, sets: Array<[number, number]>, plannedSessionId: string | null = null): SessionLogDraft => ({
  date,
  plannedSessionId,
  title: "Chest + Tri",
  items: [
    { type: "strength", exercise: "Bench press", movement: "bench", sets: sets.map(([weightLb, reps]) => ({ weightLb, reps })) },
  ],
  notes: null,
  rawText: "did bench",
});

describe("log_session", () => {
  it("adds the log, marks the planned session done in a new version, and records an estimated PR", async () => {
    const v1 = await repo.saveWeekPlan(db, week(WEEK), "initial");
    await repo.addRecords(db, [{ metric: "bench_1rm", value: 200, date: "2026-12-01", source: "entered" }]);

    const { effects } = await applyProposal(db, { type: "log_session", log: benchLog(WEEK, [[185, 5], [185, 5], [185, 5]]) }, WEEK);

    const [log] = await repo.listLogs(db, WEEK, WEEK);
    expect(log.plannedSessionId).toBe(v1.sessions[0].id); // matched by date
    const v2 = await repo.getWeekPlan(db, WEEK);
    expect(v2?.version).toBe(2);
    expect(v2?.sessions[0]).toMatchObject({ id: v1.sessions[0].id, status: "done", logId: log.id });
    expect(v2?.sessions[6].status).toBe("planned");

    const best = (await repo.listRecords(db)).filter((r) => r.metric === "bench_1rm").at(-1);
    expect(best).toMatchObject({ value: 216, source: "estimated", date: WEEK }); // 185 × (1 + 5/30) ≈ 215.8
    expect(effects).toEqual(["Logged Chest + Tri", "Marked Chest + Tri done (week 1 v2)", "New record: Bench 1RM 216 lb (est.)"]);
  });

  it("marks partial when a planned lift is missing, and does not add a record that isn't better", async () => {
    const v1 = await repo.saveWeekPlan(db, week(WEEK), "initial");
    await repo.addRecords(db, [{ metric: "longest_run_mi", value: 10, date: "2026-12-01", source: "entered" }]);
    const sunday = v1.sessions[6];
    await applyProposal(
      db,
      {
        type: "log_session",
        log: {
          date: "2027-01-09", // Saturday: the id wins over the date
          plannedSessionId: sunday.id,
          title: "Long run",
          items: [{ type: "run", runType: "long", distanceMi: 4, durationSec: 2400, detail: null }],
          notes: null,
          rawText: "cut it short",
        },
      },
      "2027-01-09",
    );
    const v2 = await repo.getWeekPlan(db, WEEK);
    expect(v2?.sessions[6].status).toBe("partial");
    expect(await repo.listRecords(db)).toHaveLength(1);
  });

  it("a single on a test day is a tested 1RM", async () => {
    await repo.saveWeekPlan(db, week(WEEK, { isTest: true }), "initial");
    const { effects } = await applyProposal(db, { type: "log_session", log: benchLog(WEEK, [[225, 1]]) }, WEEK);
    expect((await repo.listRecords(db))[0]).toMatchObject({ metric: "bench_1rm", value: 225, source: "tested" });
    expect(effects).toContain("New record: Bench 1RM 225 lb");
  });

  it("logs without a plan", async () => {
    const { effects } = await applyProposal(db, { type: "log_session", log: benchLog(WEEK, [[135, 10]]) }, WEEK);
    expect(effects[0]).toBe("Logged Chest + Tri");
    expect(await repo.getWeekPlan(db, WEEK)).toBeNull();
  });
});

describe("change_week", () => {
  it("replaces only the changed days in a new chat_change version; after = null becomes rest", async () => {
    const v1 = await repo.saveWeekPlan(db, week(WEEK), "initial");
    const { effects } = await applyProposal(
      db,
      {
        type: "change_week",
        weekStart: WEEK,
        changes: [
          { date: "2027-01-04", before: chest("2027-01-04"), after: null },
          { date: "2027-01-05", before: rest("2027-01-05"), after: chest("2027-01-05") },
        ],
        concern: null,
      },
      WEEK,
    );
    const v2 = await repo.getWeekPlan(db, WEEK);
    expect(v2).toMatchObject({ version: 2, source: "chat_change", summary: "Base week" });
    expect(v2?.sessions.map((s) => s.title)).toEqual(["Rest", "Chest + Tri", "Rest", "Rest", "Rest", "Rest", "Run · Long"]);
    expect(v2?.sessions[6].id).toBe(v1.sessions[6].id);
    expect(effects).toEqual(["Week 1 updated (v2): Mon → Rest, Tue → Chest + Tri"]);
    expect(generate).not.toHaveBeenCalled();
  });

  it("rejects a day outside the week", async () => {
    await repo.saveWeekPlan(db, week(WEEK), "initial");
    await expect(
      applyProposal(
        db,
        { type: "change_week", weekStart: WEEK, changes: [{ date: NEXT, before: null, after: null }], concern: null },
        WEEK,
      ),
    ).rejects.toBeInstanceOf(ApplyError);
  });
});

describe("change_goals and replanning", () => {
  const goal: GoalDraft = {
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

  it("updates the goal, then replans the current week keeping days before today", async () => {
    const v1 = await repo.saveWeekPlan(db, week(WEEK), "initial");
    const g = await repo.addGoal(db, goal, "Q1 goals");
    generate.mockImplementation(async ({ weekStart }) => ({
      draft: { ...week(weekStart), summary: "Lighter bench", sessions: weekDates(weekStart).map(rest) },
      violations: [],
      attempts: 1,
    }));

    const { effects } = await applyProposal(
      db,
      { type: "change_goals", changes: [{ op: "update", goalId: g.id, goal: { ...goal, target: 225 }, reason: "shoulder" }] },
      "2027-01-06", // Wednesday
    );

    expect(effects).toEqual(["Updated goal: Bench 1RM 235 → 225 lb", "Week 1 replanned (v2)"]);
    const call = generate.mock.calls[0][0];
    expect(call.weekStart).toBe(WEEK);
    expect(call.reason).toContain("goal change: Bench 1RM 235 → 225");
    const v2 = await repo.getWeekPlan(db, WEEK);
    expect(v2?.source).toBe("on_demand");
    expect(v2?.sessions[0]).toEqual(v1.sessions[0]); // Monday kept
    expect(v2?.sessions[1].title).toBe("Rest"); // Tuesday kept (rest either way)
    expect(v2?.sessions[6].title).toBe("Rest"); // Sunday regenerated
    expect((await repo.listGoals(db))[0].target).toBe(225);
  });

  it("a first plan started mid-week marks the days before today 'Not planned', not missed", async () => {
    generate.mockImplementation(async ({ weekStart }) => ({
      draft: { ...week(weekStart), sessions: weekDates(weekStart).map((d) => chest(d)) },
      violations: [],
      attempts: 1,
    }));
    const plan = await replanWeek(db, WEEK, { reason: "first plan", source: "on_demand", today: "2027-01-06", keepBefore: "2027-01-06" });
    expect(plan.sessions.slice(0, 2).map((s) => [s.title, s.kind])).toEqual([
      ["Not planned", "rest"],
      ["Not planned", "rest"],
    ]);
    expect(plan.sessions[2].title).toBe("Chest + Tri"); // today on is planned
  });

  it("a goal change on a Sunday also plans the coming week", async () => {
    generate.mockImplementation(async ({ weekStart }) => ({
      draft: { ...week(weekStart), sessions: weekDates(weekStart).map(rest) },
      violations: [],
      attempts: 1,
    }));
    const { effects } = await applyProposal(db, { type: "change_goals", changes: [{ op: "add", goalId: null, goal, reason: "Q1" }] }, "2027-01-10");
    expect(generate.mock.calls.map((c) => c[0].weekStart)).toEqual([WEEK, NEXT]);
    expect(effects).toEqual(["Added goal: Bench 1RM 235 lb", "Week 1 replanned (v1)", "Week 2 replanned (v1)"]);
  });

  it("still saves when limits remain violated, flagging them in the summary", async () => {
    generate.mockResolvedValue({
      draft: { ...week(NEXT), summary: "Next week", sessions: week(NEXT).sessions.slice(0, 6) },
      violations: [],
      attempts: 3,
    });
    const plan = await replanWeek(db, NEXT, { reason: "weekly review", source: "weekly", today: "2027-01-10" });
    expect(plan.source).toBe("weekly");
    expect(plan.summary).toMatch(/^Next week \(Some limits flagged: Plan has 6 sessions/);
  });

  it("a coach failure fails `replan` but not a goal change that already landed", async () => {
    generate.mockRejectedValue(new Error("OPENROUTER_API_KEY is not set"));
    await expect(applyProposal(db, { type: "replan", weekStart: WEEK, reason: "asked" }, WEEK)).rejects.toBeInstanceOf(
      CoachUnavailableError,
    );
    const { effects } = await applyProposal(db, { type: "change_goals", changes: [{ op: "add", goalId: null, goal, reason: "Q1" }] }, WEEK);
    expect(effects[0]).toBe("Added goal: Bench 1RM 235 lb");
    expect(effects[1]).toMatch(/^Couldn't replan .*OPENROUTER_API_KEY/);
    expect(await repo.listGoals(db)).toHaveLength(1);
  });
});
