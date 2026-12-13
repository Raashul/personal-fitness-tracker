import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/ai", () => ({ runChatTurn: vi.fn(), generateWeekPlans: vi.fn(), followUpAfterApply: vi.fn() }));

import type { GoalDraft, PlannedSessionDraft, SessionLogDraft, WeekPlanDraft } from "@/domain/types";
import { createDb, type Db } from "@/db/client";
import * as repo from "@/db/repo";
import { generateWeekPlans } from "@/lib/ai";
import { weekDates } from "@/lib/dates";
import { applyProposal, replanWeeks } from "./apply";
import { ApplyError, CoachUnavailableError } from "./errors";

const generate = vi.mocked(generateWeekPlans);
const WEEK = "2027-01-03"; // Sun, week 1 of 2027-Q1
const NEXT = "2027-01-10";
const W3 = "2027-01-17";
const W4 = "2027-01-24";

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
    await repo.addRecords(db, [{ metric: "bench_1rm", value: 200, date: "2026-11-30", source: "entered" }]);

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
    await repo.addRecords(db, [{ metric: "longest_run_mi", value: 10, date: "2026-11-30", source: "entered" }]);
    const sunday = v1.sessions[6];
    await applyProposal(
      db,
      {
        type: "log_session",
        log: {
          date: "2027-01-08", // Friday: the id wins over the date
          plannedSessionId: sunday.id,
          title: "Long run",
          items: [{ type: "run", runType: "long", distanceMi: 4, durationSec: 2400, detail: null }],
          notes: null,
          rawText: "cut it short",
        },
      },
      "2027-01-08",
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
          { date: "2027-01-03", before: chest("2027-01-03"), after: null },
          { date: "2027-01-04", before: rest("2027-01-04"), after: chest("2027-01-04") },
        ],
        concern: null,
      },
      WEEK,
    );
    const v2 = await repo.getWeekPlan(db, WEEK);
    expect(v2).toMatchObject({ version: 2, source: "chat_change", summary: "Base week" });
    expect(v2?.sessions.map((s) => s.title)).toEqual(["Rest", "Chest + Tri", "Rest", "Rest", "Rest", "Rest", "Run · Long"]);
    expect(v2?.sessions[6].id).toBe(v1.sessions[6].id);
    expect(effects).toEqual(["Week 1 updated (v2): Sun → Rest, Mon → Chest + Tri"]);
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

  const planAll = (make: (weekStart: string) => WeekPlanDraft) =>
    generate.mockImplementation(async ({ weekStarts }) => ({ drafts: weekStarts.map(make), violations: [], attempts: 1 }));
  const allRest = (weekStart: string): WeekPlanDraft => ({ ...week(weekStart), summary: "Lighter bench", sessions: weekDates(weekStart).map(rest) });
  const withBench = (draft: WeekPlanDraft, weightLb: number): WeekPlanDraft => ({
    ...draft,
    sessions: draft.sessions.map((s) =>
      s.kind === "strength"
        ? { ...s, items: s.items.map((i) => (i.type === "strength" ? { ...i, sets: i.sets.map((x) => ({ ...x, weightLb })) } : i)) }
        : s,
    ),
  });

  it("updates the goal, then replans the whole window in one call, keeping days before today", async () => {
    const v1 = await repo.saveWeekPlan(db, week(WEEK), "initial");
    const g = await repo.addGoal(db, goal, "Q1 goals");
    planAll(allRest);

    const { effects } = await applyProposal(
      db,
      { type: "change_goals", changes: [{ op: "update", goalId: g.id, goal: { ...goal, target: 225 }, reason: "shoulder" }] },
      "2027-01-05", // Tuesday
    );

    expect(effects).toEqual(["Updated goal: Bench 1RM 235 → 225 lb", "Weeks 1–3 replanned"]);
    expect(generate).toHaveBeenCalledTimes(1);
    const call = generate.mock.calls[0][0];
    expect(call.weekStarts).toEqual([WEEK, NEXT, W3]);
    expect(call.reason).toContain("goal change: Bench 1RM 235 → 225");
    const v2 = await repo.getWeekPlan(db, WEEK);
    expect(v2?.source).toBe("on_demand");
    expect(v2?.sessions[0]).toEqual(v1.sessions[0]); // Sunday kept
    expect(v2?.sessions[6].title).toBe("Rest"); // Saturday regenerated
    expect((await repo.listWeekPlans(db, NEXT, W3)).map((w) => [w.weekStart, w.version, w.source])).toEqual([
      [NEXT, 1, "on_demand"],
      [W3, 1, "on_demand"],
    ]);
    expect((await repo.listGoals(db))[0].target).toBe(225);
  });

  it("a first plan started mid-week marks the days before today 'Not planned', not missed", async () => {
    planAll((weekStart) => ({ ...week(weekStart), sessions: weekDates(weekStart).map((d) => chest(d)) }));
    const [plan, next] = await replanWeeks(db, WEEK, { reason: "first plan", source: "on_demand", today: "2027-01-05", keepBefore: "2027-01-05" });
    expect(plan.sessions.slice(0, 2).map((s) => [s.title, s.kind])).toEqual([
      ["Not planned", "rest"],
      ["Not planned", "rest"],
    ]);
    expect(plan.sessions[2].title).toBe("Chest + Tri"); // today on is planned
    expect(next.sessions.every((s) => s.title === "Chest + Tri")).toBe(true);
  });

  it("keeps logged sessions and tells the planner those days are fixed", async () => {
    await repo.saveWeekPlan(db, week(WEEK), "initial");
    await applyProposal(db, { type: "log_session", log: benchLog(WEEK, [[185, 5], [185, 5], [185, 5]]) }, WEEK);
    planAll(allRest);
    const plans = await replanWeeks(db, WEEK, { reason: "asked", source: "on_demand", today: "2027-01-05" });
    expect(plans.map((p) => p.weekStart)).toEqual([WEEK, NEXT, W3]);
    expect(plans[0].sessions[0]).toMatchObject({ title: "Chest + Tri", status: "done" });
    expect(plans[0].sessions[0].logId).not.toBeNull();
    expect(plans[0].sessions[1].title).toBe("Rest");
    expect(generate.mock.calls[0][0].reason).toContain("already fixed and will be kept as they are: 2027-01-03.");
  });

  it("validates each week against the block's earlier drafts, not only the stored weeks", async () => {
    await repo.saveWeekPlan(db, week(WEEK), "initial"); // bench 185
    // 175 then 190: +5 over the stored 185 but +15 over the week before it (max +10).
    planAll((weekStart) => withBench(week(weekStart), weekStart === NEXT ? 175 : 190));
    const [next, w3] = await replanWeeks(db, NEXT, { reason: "weekly review", source: "weekly", today: "2027-01-09" });

    expect(generate.mock.calls[0][0].weekStarts).toEqual([NEXT, W3]);
    expect(next.summary).toBe("Base week");
    expect(w3.summary).toMatch(/^Base week \(Some limits flagged: Bench top set 190 is \+15 lb over the week of 2027-01-10's 175; max \+10\.\)$/);
    const violations = generate.mock.calls[0][0].validate([withBench(week(NEXT), 175), withBench(week(W3), 190)]);
    expect(violations.map((v) => [v.weekStart, v.code])).toEqual([[W3, "lift_jump"]]);
  });

  it("the Saturday cron plans next week through two weeks past it", async () => {
    planAll(allRest);
    const plans = await replanWeeks(db, NEXT, { reason: "weekly review", source: "weekly", today: "2027-01-09", through: W4 });
    expect(generate.mock.calls[0][0].weekStarts).toEqual([NEXT, W3, W4]);
    expect(plans.map((p) => [p.weekNumber, p.source])).toEqual([
      [2, "weekly"],
      [3, "weekly"],
      [4, "weekly"],
    ]);
  });

  it("a replan proposal rebuilds from its week through the end of the window", async () => {
    planAll(allRest);
    const { effects } = await applyProposal(db, { type: "replan", weekStart: "2027-01-12", reason: "fresh start" }, "2027-01-05");
    expect(generate.mock.calls[0][0].weekStarts).toEqual([NEXT, W3]);
    expect(effects).toEqual(["Weeks 2–3 replanned"]);
  });

  it("time off in the third week replans from that week only", async () => {
    planAll(allRest);
    const { effects } = await applyProposal(
      db,
      { type: "set_time_off", entries: [{ start: "2027-01-19", end: "2027-01-21", kind: "travel", note: null }] },
      "2027-01-05",
    );
    expect(generate.mock.calls.map((c) => c[0].weekStarts)).toEqual([[W3]]);
    expect(effects).toEqual(["Time off 2027-01-19 → 2027-01-21 (travel)", "Week 3 replanned (v1)"]);
  });

  it("time off past the window does not replan", async () => {
    await applyProposal(db, { type: "set_time_off", entries: [{ start: "2027-02-01", end: "2027-02-03", kind: "travel", note: null }] }, "2027-01-05");
    expect(generate).not.toHaveBeenCalled();
  });

  it("still saves when limits remain violated, flagging them in the week they belong to", async () => {
    generate.mockResolvedValue({
      drafts: [{ ...week(NEXT), summary: "Next week", sessions: week(NEXT).sessions.slice(0, 6) }, week(W3)],
      violations: [],
      attempts: 3,
    });
    const [next, w3] = await replanWeeks(db, NEXT, { reason: "weekly review", source: "weekly", today: "2027-01-09" });
    expect(next.source).toBe("weekly");
    expect(next.summary).toMatch(/^Next week \(Some limits flagged: Plan has 6 sessions/);
    expect(w3.summary).toBe("Base week");
  });

  it("a coach failure fails `replan` but not a goal change that already landed", async () => {
    generate.mockRejectedValue(new Error("OPENROUTER_API_KEY is not set"));
    await expect(applyProposal(db, { type: "replan", weekStart: WEEK, reason: "asked" }, WEEK)).rejects.toBeInstanceOf(
      CoachUnavailableError,
    );
    const { effects } = await applyProposal(db, { type: "change_goals", changes: [{ op: "add", goalId: null, goal, reason: "Q1" }] }, WEEK);
    expect(effects[0]).toBe("Added goal: Bench 1RM 235 lb");
    expect(effects[1]).toMatch(/^Couldn't replan week of 2027-01-03 .*OPENROUTER_API_KEY/);
    expect(await repo.listGoals(db)).toHaveLength(1);
  });
});
