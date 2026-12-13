import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS, type ChatMessage, type CoachContext, type PlannedSession, type WeekPlanDraft } from "@/domain/types";
import { followUpAfterApply, generateWeekPlans, runChatTurn, setAnthropicClient, type PlanViolation } from "./index";
import { weekDates } from "@/lib/dates";
import type { ClaudeMessage, CreateParams } from "./client";

// ---------------------------------------------------------------- fixtures

function session(id: string, date: string, title: string, kind: PlannedSession["kind"]): PlannedSession {
  return {
    id,
    date,
    kind,
    title,
    items:
      kind === "strength"
        ? [
            { type: "strength", exercise: "Bench press", movement: "bench", sets: [1, 2, 3].map(() => ({ weightLb: 205, reps: 5 })), isTest: false },
            { type: "accessory", exercise: "Dips", prescription: "3 × 12" },
          ]
        : kind === "run"
          ? [{ type: "run", runType: "tempo", distanceMi: 4, paceSecPerMi: { min: 480, max: 495 }, structure: "1 easy, 2 tempo, 1 easy" }]
          : [],
    note: null,
    critical: false,
    status: "planned",
    logId: null,
  };
}

const WEEK = "2026-12-14";
const context: CoachContext = {
  today: "2026-12-16", // Wednesday
  quarter: "2026-Q4",
  weekNumber: 11,
  settings: DEFAULT_SETTINGS,
  goals: [],
  goalChanges: [],
  assessments: [],
  upcomingWeeks: [],
  currentWeek: {
    id: "plan-1",
    weekStart: WEEK,
    isDeload: false,
    summary: "Ramp-in week.",
    quarter: "2026-Q4",
    weekNumber: 11,
    version: 1,
    source: "weekly",
    createdAt: "2026-12-13T22:00:00Z",
    sessions: [
      session("sess-mon", "2026-12-14", "Chest + Tri", "strength"),
      session("sess-tue", "2026-12-15", "Run · Quality", "run"),
      session("sess-wed", "2026-12-16", "Back + Bi", "strength"),
      session("sess-thu", "2026-12-17", "Legs", "strength"),
      session("sess-fri", "2026-12-18", "Rest", "rest"),
      session("sess-sat", "2026-12-19", "Shoulders", "strength"),
      session("sess-sun", "2026-12-20", "Run · Long", "run"),
    ],
  },
  lastWeekReview: null,
  recentLogs: [],
  records: [{ id: "r1", metric: "bench_1rm", value: 225, date: "2026-11-30", source: "entered" }],
  weights: [],
  timeOff: [],
};

function msg(role: ChatMessage["role"], text: string, extra: Partial<ChatMessage> = {}): ChatMessage {
  return { id: `${role}-${text.length}`, role, text, proposal: null, proposalStatus: null, createdAt: "2026-12-16T12:00:00Z", ...extra };
}

type Block = { type: "text"; text: string } | { type: "tool_use"; id: string; name: string; input: unknown };

function reply(content: Block[], stop_reason = content.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn"): ClaudeMessage {
  return { id: "msg", type: "message", role: "assistant", model: "test", content, stop_reason, stop_sequence: null, usage: {} } as unknown as ClaudeMessage;
}
const text = (t: string): Block => ({ type: "text", text: t });
const tool = (name: string, input: unknown, id = "tu_1"): Block => ({ type: "tool_use", id, name, input });

let calls: CreateParams[];
function mockReplies(...replies: ClaudeMessage[]) {
  const create = vi.fn(async (params: CreateParams) => {
    calls.push(structuredClone(params));
    const next = replies.shift();
    if (!next) throw new Error("no more mocked replies");
    return next;
  });
  setAnthropicClient({ messages: { create } });
  return create;
}

beforeEach(() => {
  calls = [];
});
afterEach(() => {
  setAnthropicClient(null);
});

const systemText = (p: CreateParams) => (p.system as Array<{ text: string }>).map((b) => b.text).join("\n");
const lastMessage = (p: CreateParams) => p.messages[p.messages.length - 1];

const benchLog = {
  message: "Solid. Here's Monday.",
  log: {
    date: "2026-12-14",
    plannedSessionId: "sess-mon",
    title: "Chest + Tri",
    items: [
      { type: "strength", exercise: "Bench press", movement: "bench", sets: [{ weightLb: 205, reps: 5 }, { weightLb: 205, reps: 5 }, { weightLb: 205, reps: 4 }] },
      { type: "accessory", exercise: "Dips", done: true, detail: "3 × 12" },
    ],
    notes: null,
    rawText: "model paraphrase",
  },
};

// ---------------------------------------------------------------- runChatTurn

describe("runChatTurn", () => {
  it("turns a tool call into a validated proposal", async () => {
    const create = mockReplies(reply([tool("log_session", benchLog)]));
    const history = [msg("user", "Monday bench 205 for 5, three sets"), msg("assistant", "Reps on each set? And dips?")];
    const res = await runChatTurn({ text: "5, 5, 4. dips 3x12", history, context });

    expect(create).toHaveBeenCalledTimes(1);
    expect(res.text).toBe("Solid. Here's Monday.");
    expect(res.proposal?.type).toBe("log_session");
    if (res.proposal?.type !== "log_session") throw new Error("expected log_session");
    expect(res.proposal.log.plannedSessionId).toBe("sess-mon");
    expect(res.proposal.log.items).toHaveLength(2);
    // rawText is the user's own words joined, not the model's paraphrase.
    expect(res.proposal.log.rawText).toBe("Monday bench 205 for 5, three sets 5, 5, 4. dips 3x12");
  });

  it("retries when the model writes card JSON as text instead of calling the tool", async () => {
    const create = mockReplies(
      reply([text('Done.\n[card log_session applied: {"type":"log_session","log":{}}]')]),
      reply([tool("log_session", benchLog)]),
    );
    const res = await runChatTurn({ text: "5, 5, 4. dips 3x12", history: [], context });
    expect(create).toHaveBeenCalledTimes(2);
    expect(res.proposal?.type).toBe("log_session");
  });

  it("describes earlier cards in plain words, never as JSON", async () => {
    mockReplies(reply([text("Anything else?")]));
    const history = [
      msg("user", "bench 205x5x3"),
      msg("assistant", "Here's the log.", { proposal: { type: "log_session", log: { ...benchLog.log, items: benchLog.log.items as never } }, proposalStatus: "applied" }),
    ];
    await runChatTurn({ text: "thanks", history, context });
    const sent = JSON.stringify(calls[0].messages);
    expect(sent).toContain("I showed a card: session log for 2026-12-14 (Chest + Tri). The user saved it.");
    expect(sent).not.toContain('\\"type\\":\\"log_session\\"');
  });

  it("tells the coach which screen the user was on, for this turn only", async () => {
    mockReplies(reply([text("Want to lower it?")]));
    await runChatTurn({ text: "squat is too ambitious", from: "Goals · Q1 2027", history: [msg("user", "hi")], context });
    const sent = calls[0].messages as Array<{ role: string; content: string }>;
    expect(sent.at(-1)?.content).toBe("[On screen: Goals · Q1 2027]\nsquat is too ambitious");
    expect(sent[0].content).toBe("hi");
  });

  it("returns a follow-up question with no proposal on a text-only reply", async () => {
    mockReplies(reply([text("Nice. How many reps on each set, and did you get to the flies?")]));
    const res = await runChatTurn({ text: "bench 205, three sets, then dips and flies", history: [], context });
    expect(res.proposal).toBeNull();
    expect(res.text).toContain("How many reps");
  });

  it("feeds invalid tool input back once and accepts the corrected call", async () => {
    const create = mockReplies(
      reply([tool("log_weight", { message: "Got it.", entry: { date: "2026-12-16", weightLb: -180 } }, "tu_bad")]),
      reply([tool("log_weight", { message: "Got it, 180.", entry: { date: "2026-12-16", weightLb: 180 } }, "tu_ok")]),
    );
    const res = await runChatTurn({ text: "weighed 180 this morning", history: [], context });

    expect(create).toHaveBeenCalledTimes(2);
    const retry = lastMessage(calls[1]);
    expect(retry.role).toBe("user");
    const result = (retry.content as unknown as Array<Record<string, unknown>>)[0];
    expect(result.type).toBe("tool_result");
    expect(result.tool_use_id).toBe("tu_bad");
    expect(result.is_error).toBe(true);
    expect(String(result.content)).toContain("weightLb");
    expect(res.proposal).toEqual({ type: "log_weight", entry: { date: "2026-12-16", weightLb: 180 } });
    expect(res.text).toBe("Got it, 180.");
  });

  it("asks the user to rephrase after two invalid calls", async () => {
    const bad = { message: "x", entry: { date: "Dec 16", weightLb: 180 } };
    const create = mockReplies(reply([tool("log_weight", bad)]), reply([tool("log_weight", bad)]));
    const res = await runChatTurn({ text: "180", history: [], context });
    expect(create).toHaveBeenCalledTimes(2);
    expect(res.proposal).toBeNull();
    expect(res.text).toMatch(/again/);
  });

  it("puts today's weekday, session ids and caching in the request", async () => {
    mockReplies(reply([text("Back + Bi today.")]));
    await runChatTurn({ text: "what's today?", history: [msg("assistant", "Welcome!"), msg("user", "hi")], context });
    const p = calls[0];
    const sys = systemText(p);
    expect(sys).toContain("TODAY: Wednesday 2026-12-16");
    for (const id of ["sess-mon", "sess-wed", "sess-sun"]) expect(sys).toContain(id);
    expect(sys).toContain("bench_1rm: 225");
    const blocks = p.system as Array<{ cache_control?: unknown }>;
    expect(blocks[0].cache_control).toEqual({ type: "ephemeral" });
    expect(p.tool_choice).toEqual({ type: "auto", disable_parallel_tool_use: true });
    expect((p.tools ?? []).map((t) => (t as { name: string }).name).sort()).toEqual(
      ["change_goals", "change_week", "log_session", "log_weight", "replan", "set_records", "set_time_off", "update_split"],
    );
    // Leading assistant message dropped; the user's new text is last.
    expect(p.messages[0]).toEqual({ role: "user", content: "hi" });
    expect(lastMessage(p)).toEqual({ role: "user", content: "what's today?" });
  });

  it("fills change_week.before from the stored plan and keeps the concern", async () => {
    const after = (date: string, kind: "run" | "strength", title: string) => ({ date, kind, title, items: [], note: null, critical: false });
    mockReplies(
      reply([
        tool("change_week", {
          message: "Done. Legs slides to Friday.",
          weekStart: WEEK,
          concern: "Run then legs back to back, keep the run easy.",
          changes: [
            { date: "2026-12-17", before: null, after: after("2026-12-17", "run", "Run · Easy") },
            { date: "2026-12-18", before: null, after: after("2026-12-18", "strength", "Legs") },
          ],
        }),
      ]),
    );
    const res = await runChatTurn({ text: "run instead of legs thursday", history: [], context });
    if (res.proposal?.type !== "change_week") throw new Error("expected change_week");
    expect(res.proposal.concern).toContain("back to back");
    expect(res.proposal.changes[0].before?.title).toBe("Legs");
    expect(res.proposal.changes[1].before?.title).toBe("Rest");
  });
});

// ---------------------------------------------------------------- generateWeekPlans

const NEXT = "2026-12-20";
const AFTER = "2026-12-27";

function weekDraft(benchWeight: number, weekStart = NEXT): WeekPlanDraft {
  return {
    weekStart,
    isDeload: false,
    summary: "Clean week, bench moves up.",
    sessions: weekDates(weekStart).map((date, i) => ({
      date,
      kind: i === 1 ? "strength" : "rest",
      title: i === 1 ? "Chest + Tri" : "Rest",
      items: i === 1 ? [{ type: "strength", exercise: "Bench press", movement: "bench", sets: [{ weightLb: benchWeight, reps: 5 }], isTest: false }] : [],
      note: null,
      critical: false,
    })),
  };
}
const bench = (d: WeekPlanDraft) => {
  const top = d.sessions[1].items[0];
  return top.type === "strength" ? (top.sets[0].weightLb ?? 0) : 0;
};
const plan = (...weeks: WeekPlanDraft[]) => ({ weeks });
const toolResult = (p: CreateParams) => (lastMessage(p).content as unknown as Array<Record<string, unknown>>)[0];

describe("generateWeekPlans", () => {
  it("submits every requested week in one call and feeds violations back with their week", async () => {
    const create = mockReplies(
      reply([tool("submit_plan", plan(weekDraft(215), weekDraft(240, AFTER)), "tu_a")]),
      reply([tool("submit_plan", plan(weekDraft(215), weekDraft(225, AFTER)), "tu_b")]),
    );
    const validate = vi.fn((drafts: WeekPlanDraft[]): PlanViolation[] =>
      drafts.flatMap((d, i) =>
        i > 0 && bench(d) - bench(drafts[i - 1]) > 10
          ? [{ weekStart: d.weekStart, code: "lift_jump" as const, date: d.sessions[1].date, message: "bench +25 lb, max +10" }]
          : [],
      ),
    );
    const res = await generateWeekPlans({ weekStarts: [NEXT, AFTER], reason: "weekly review", context, validate });

    expect(create).toHaveBeenCalledTimes(2);
    expect(res.attempts).toBe(2);
    expect(res.violations).toEqual([]);
    expect(res.drafts.map((d) => [d.weekStart, bench(d)])).toEqual([
      [NEXT, 215],
      [AFTER, 225],
    ]);
    expect(calls[0].tools).toEqual([expect.objectContaining({ name: "submit_plan" })]);
    expect(calls[0].max_tokens).toBe(16000);
    const feedback = toolResult(calls[1]);
    expect(feedback.tool_use_id).toBe("tu_a");
    expect(String(feedback.content)).toContain(`week of ${AFTER} [lift_jump] 2026-12-28: bench +25 lb`);
    const request = String(calls[0].messages[0].content);
    expect(request).toContain(`## Week of ${NEXT}`);
    expect(request).toContain(`## Week of ${AFTER}`);
    expect(request).toContain("Monday 2026-12-28");
    expect(request).toContain("Reason for this plan: weekly review");
  });

  it("rejects a submission whose weeks don't match the request, then accepts the fixed one in order", async () => {
    mockReplies(
      reply([tool("submit_plan", plan(weekDraft(215)), "tu_a")]),
      reply([tool("submit_plan", plan(weekDraft(215), weekDraft(215, "2027-01-03")), "tu_b")]),
      reply([tool("submit_plan", plan(weekDraft(220, AFTER), weekDraft(215)), "tu_c")]),
    );
    const res = await generateWeekPlans({ weekStarts: [NEXT, AFTER], reason: "weekly", context, validate: () => [] });
    expect(res.attempts).toBe(3);
    expect(res.drafts.map((d) => d.weekStart)).toEqual([NEXT, AFTER]);
    expect(toolResult(calls[1])).toMatchObject({ tool_use_id: "tu_a", is_error: true });
    expect(String(toolResult(calls[1]).content)).toContain(`Missing: ${AFTER}`);
    expect(String(toolResult(calls[2]).content)).toContain("Not requested: 2027-01-03");
  });

  it("tells the planner to keep the user's own edits to a projected week", async () => {
    mockReplies(reply([tool("submit_plan", plan(weekDraft(215)))]));
    if (!context.currentWeek) throw new Error("fixture needs a current week");
    const edited = { ...context.currentWeek, id: "plan-2", weekStart: NEXT, version: 3, source: "chat_change" as const };
    await generateWeekPlans({ weekStarts: [NEXT], reason: "weekly", context: { ...context, upcomingWeeks: [edited] }, validate: () => [] });
    const request = String(calls[0].messages[0].content);
    expect(request).toContain("Existing plan: v3 (chat_change)");
    expect(request).toContain("keep their day layout and changes");
    expect(systemText(calls[0])).toContain("UPCOMING WEEK PLAN (week of 2026-12-20) (weekStart 2026-12-20");
  });

  it("stops after 3 attempts and returns the remaining violations", async () => {
    const create = mockReplies(
      reply([tool("submit_plan", plan(weekDraft(260)))]),
      reply([tool("submit_plan", plan(weekDraft(255)))]),
      reply([tool("submit_plan", plan(weekDraft(250)))]),
    );
    const violation: PlanViolation = { weekStart: NEXT, code: "lift_jump", date: null, message: "too heavy" };
    const res = await generateWeekPlans({ weekStarts: [NEXT], reason: "weekly", context, validate: () => [violation] });
    expect(create).toHaveBeenCalledTimes(3);
    expect(res.attempts).toBe(3);
    expect(res.violations).toEqual([violation]);
    expect(bench(res.drafts[0])).toBe(250);
  });

  it("counts a schema-invalid plan or a missing tool call as an attempt", async () => {
    const broken = { ...weekDraft(215), weekStart: "next sunday" };
    mockReplies(reply([text("Here's the plan...")]), reply([tool("submit_plan", plan(broken))]), reply([tool("submit_plan", plan(weekDraft(215)))]));
    const res = await generateWeekPlans({ weekStarts: [NEXT], reason: "weekly", context, validate: () => [] });
    expect(res.attempts).toBe(3);
    expect(res.violations).toEqual([]);
    expect(String(lastMessage(calls[1]).content)).toContain("submit_plan");
    const schemaError = toolResult(calls[2]);
    expect(schemaError.is_error).toBe(true);
    expect(String(schemaError.content)).toContain("weekStart");
  });
});

// ---------------------------------------------------------------- followUpAfterApply + client

describe("followUpAfterApply", () => {
  it("writes a short line from the effects without calling the model", async () => {
    const create = mockReplies();
    const line = await followUpAfterApply({
      proposal: { type: "log_session", log: { ...benchLog.log, items: benchLog.log.items as never } },
      effects: ["Logged Chest + Tri", "Marked Chest + Tri partial (week 3 v2)", "New record: Bench 1RM 225 lb (est.)"],
      context,
    });
    expect(line.startsWith("Saved. New record: Bench 1RM 225 lb (est.).")).toBe(true);
    expect(line).not.toContain("Logged");
    expect(line).not.toContain("Marked");
    expect(create).not.toHaveBeenCalled();
  });
});

describe("client", () => {
  it("throws a clear error when OPENROUTER_API_KEY is missing", async () => {
    setAnthropicClient(null);
    const saved = process.env.OPENROUTER_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
    try {
      await expect(runChatTurn({ text: "hi", history: [], context })).rejects.toThrow(/OPENROUTER_API_KEY/);
    } finally {
      if (saved !== undefined) process.env.OPENROUTER_API_KEY = saved;
    }
  });
});
