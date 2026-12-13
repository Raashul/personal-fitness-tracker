// CONTRACT — AI coach. Talks to the Claude API. Never writes to the database:
// it returns text and at most one Proposal; the data layer persists and applies.
// Owner: ai-coach worker. Keep these exported signatures; add helpers in sibling files.
import type {
  ChatMessage,
  CoachContext,
  GuardrailViolation,
  IsoDate,
  PlannedSession,
  PlannedSessionDraft,
  Proposal,
  WeekPlanDraft,
} from "@/domain/types";
import { addDays, quarterWeeks, trainingQuarterOf, weekDates, weekNumberInQuarter, weekdayOf } from "@/lib/dates";
import { callClaude, firstToolUse, textOf, type MessageParam, type TextBlockParam } from "./client";
import { COACH_SYSTEM, PLANNER_SYSTEM, serializeContext, weekdayName, withScreenNote } from "./prompt";
import { PROPOSAL_TOOLS, SUBMIT_WEEK_PLAN_TOOL, parseProposalCall, parseWeekPlan } from "./tools";

export { setAnthropicClient, type CoachClient } from "./client";

export interface ChatTurnResult {
  /** What the coach says. Follow-up questions go here when info is missing. */
  text: string;
  /** Set only when the coach has everything it needs for a write. */
  proposal: Proposal | null;
}

const HISTORY_LIMIT = 30;
const REPHRASE_TEXT = "Sorry, I didn't catch all of that. Can you say it again a bit differently?";
const REFUSAL_TEXT = "I can't help with that one. Anything training-related I can do?";
const CARD_TEXT = "Look right? Tap to confirm.";

/** Stable instructions first (cached together with the tools), then the per-turn context. */
function systemBlocks(instructions: string, context: CoachContext): TextBlockParam[] {
  return [
    { type: "text", text: instructions, cache_control: { type: "ephemeral" } },
    { type: "text", text: `# Context\n${serializeContext(context)}`, cache_control: { type: "ephemeral" } },
  ];
}

function historyToMessages(history: ChatMessage[], text: string): MessageParam[] {
  const out: MessageParam[] = [];
  for (const m of history.slice(-HISTORY_LIMIT)) {
    let content = m.text.trim();
    if (m.role === "assistant" && m.proposal) {
      // Plain words, never the card's JSON: the model imitates whatever format it sees here.
      content += `\n(I showed a card: ${describeProposal(m.proposal)}. ${CARD_OUTCOME[m.proposalStatus ?? "pending"]})`;
    }
    if (!content.trim()) continue;
    if (out.length === 0 && m.role === "assistant") continue; // the API needs a user turn first
    out.push({ role: m.role, content: content.trim() });
  }
  out.push({ role: "user", content: text });
  return out;
}

const CARD_OUTCOME = {
  pending: "The user has not confirmed it.",
  applied: "The user saved it.",
  dismissed: "The user dismissed it.",
} as const;

function describeProposal(p: Proposal): string {
  switch (p.type) {
    case "log_session":
      return `session log for ${p.log.date} (${p.log.title})`;
    case "log_weight":
      return `weight ${p.entry.weightLb} lb on ${p.entry.date}`;
    case "change_week":
      return `week change for ${p.changes.map((c) => c.date).join(", ")}`;
    case "change_goals":
      return `goal changes: ${p.changes.map((c) => `${c.op} ${c.goal?.label ?? c.goalId}`).join(", ")}`;
    case "set_records":
      return `current bests: ${p.records.map((r) => r.metric).join(", ")}`;
    case "set_time_off":
      return `time off ${p.entries.map((e) => `${e.start} to ${e.end}`).join(", ")}`;
    case "update_split":
      return "a new weekly split";
    case "replan":
      return `a replan of the week of ${p.weekStart}`;
  }
}

/** Card data written as text instead of a tool call (e.g. `{"type":"change_week"`). */
const CARD_AS_TEXT = /\{\s*"type"\s*:\s*"(log_session|log_weight|change_week|change_goals|set_records|set_time_off|update_split|replan)"/;

/** The user's words for the current log: everything they said since the last finished card. */
function userWordsForLog(history: ChatMessage[], text: string): string {
  let start = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    const m = history[i];
    if (m.role === "assistant" && m.proposal && (m.proposalStatus === "applied" || m.proposal.type !== "log_session")) {
      start = i + 1;
      break;
    }
  }
  return [...history.slice(start).filter((m) => m.role === "user").map((m) => m.text), text]
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(-12)
    .join(" ");
}

function toDraft(s: PlannedSession): PlannedSessionDraft {
  return { date: s.date, kind: s.kind, title: s.title, items: s.items, note: s.note, critical: s.critical };
}

/** Deterministic fix-ups where code knows better than the model (ids, the plan as stored, the raw words). */
function finalizeProposal(proposal: Proposal, ctx: CoachContext, history: ChatMessage[], text: string): Proposal {
  const week = ctx.currentWeek;
  switch (proposal.type) {
    case "log_session": {
      const log = { ...proposal.log, rawText: userWordsForLog(history, text) };
      const sessions = week?.sessions ?? [];
      if (log.plannedSessionId !== null && !sessions.some((s) => s.id === log.plannedSessionId)) {
        log.plannedSessionId = sessions.find((s) => s.date === log.date && s.kind !== "rest")?.id ?? null;
      }
      return { ...proposal, log };
    }
    case "change_week": {
      const target = [ctx.currentWeek, ctx.upcomingWeek].find((w) => w?.weekStart === proposal.weekStart);
      if (!target) return proposal;
      const changes = proposal.changes.map((c) => {
        const current = target.sessions.find((s) => s.date === c.date);
        return { ...c, before: current ? toDraft(current) : null };
      });
      return { ...proposal, changes };
    }
    default:
      return proposal;
  }
}

/**
 * One chat turn. `history` is the conversation so far, oldest first (it does not
 * include `text`). The coach asks follow-ups until a log or change is complete,
 * unless the user says to skip; then it returns a proposal for the user to confirm.
 */
export async function runChatTurn(input: {
  text: string;
  /** The screen the user was on when they started talking. */
  from?: string;
  history: ChatMessage[];
  context: CoachContext;
}): Promise<ChatTurnResult> {
  const { text, from, history, context } = input;
  const system = systemBlocks(COACH_SYSTEM, context);
  const tools = PROPOSAL_TOOLS.map((t) => t.tool);
  const messages = historyToMessages(history, from ? withScreenNote(text, from) : text);

  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await callClaude({ system, messages, tools, purpose: "chat", maxTokens: 4000 });
    if (res.stop_reason === "refusal") return { text: REFUSAL_TEXT, proposal: null };

    const said = textOf(res);
    const call = firstToolUse(res);
    if (!call && CARD_AS_TEXT.test(said)) {
      console.warn("[coach] wrote card JSON as text instead of calling a tool; retrying");
      messages.push(
        { role: "assistant", content: said },
        { role: "user", content: "(System: that card was written as text, so the user can't save it. Call the matching tool instead, with a short message.)" },
      );
      continue;
    }
    if (!call) return { text: said || REPHRASE_TEXT, proposal: null };

    const parsed = parseProposalCall(call.name, call.input);
    if (parsed.ok) {
      return {
        text: parsed.message || said || CARD_TEXT,
        proposal: finalizeProposal(parsed.proposal, context, history, text),
      };
    }
    console.warn(`[coach] invalid ${call.name} call (attempt ${attempt + 1}):\n${parsed.error}`);
    // Feed the validation error back once; the model fixes the call or asks the user.
    messages.push(
      { role: "assistant", content: res.content },
      {
        role: "user",
        content: [
          {
            type: "tool_result",
            tool_use_id: call.id,
            is_error: true,
            content: `Invalid ${call.name} input:\n${parsed.error}\nFix it and call the tool again, or ask the user if something is missing.`,
          },
        ],
      },
    );
  }
  return { text: REPHRASE_TEXT, proposal: null };
}

export interface GeneratedWeek {
  draft: WeekPlanDraft;
  /** Violations still present after the last attempt (empty on success). */
  violations: GuardrailViolation[];
  attempts: number;
}

const MAX_PLAN_ATTEMPTS = 3;

function planRequest(weekStart: IsoDate, reason: string, ctx: CoachContext): string {
  const quarter = trainingQuarterOf(weekStart);
  const split = new Map(ctx.settings.split.map((d) => [d.weekday, d]));
  const offOn = (date: IsoDate) => ctx.timeOff.find((t) => t.start <= date && date <= t.end);
  const days = weekDates(weekStart).map((date) => {
    const d = split.get(weekdayOf(date));
    const off = offOn(date);
    return `- ${weekdayName(weekdayOf(date))} ${date}: ${d ? `${d.title} [${d.kind}]` : "no split entry"}${off ? ` — TIME OFF (${off.kind})` : ""}`;
  });
  const latest = ctx.currentWeek
    ? `The CURRENT WEEK PLAN in the context (week of ${ctx.currentWeek.weekStart}) is the latest plan; use it with the logs and the review as the baseline.`
    : "There is no previous plan; start conservatively from the current bests.";
  return [
    `Build the plan for the week of ${weekStart} (Sunday) to ${addDays(weekStart, 6)} (Saturday).`,
    `Reason for this plan: ${reason}`,
    `Training quarter ${quarter}, week ${weekNumberInQuarter(weekStart)} of ${quarterWeeks(quarter).length}.`,
    "",
    "Dates and split:",
    ...days,
    "",
    latest,
    "Call submit_week_plan with the full week.",
  ].join("\n");
}

function violationsText(violations: GuardrailViolation[]): string {
  return [
    "The plan breaks these hard guardrails:",
    ...violations.map((v) => `- [${v.code}]${v.date ? ` ${v.date}` : ""}: ${v.message}`),
    "Fix every one, keep the rest of the plan as it is, and call submit_week_plan again with the full corrected week.",
  ].join("\n");
}

/**
 * Build the plan for one week. Validates with validateWeekPlan from @/lib/plan and
 * regenerates with the violations fed back, up to a few attempts.
 * `validate` is injected so callers (and tests) control the guardrail inputs.
 */
export async function generateWeekPlan(input: {
  weekStart: IsoDate;
  reason: string; // "weekly", "goal change: squat 300 → 285", …
  context: CoachContext;
  validate: (draft: WeekPlanDraft) => GuardrailViolation[];
}): Promise<GeneratedWeek> {
  const { weekStart, reason, context, validate } = input;
  const system = systemBlocks(PLANNER_SYSTEM, context);
  const messages: MessageParam[] = [{ role: "user", content: planRequest(weekStart, reason, context) }];
  let last: { draft: WeekPlanDraft; violations: GuardrailViolation[] } | null = null;
  let attempts = 0;

  while (attempts < MAX_PLAN_ATTEMPTS) {
    attempts++;
    // tool_choice stays auto (forcing a tool is rejected by current models); the prompt asks for the call.
    const res = await callClaude({ system, messages, tools: [SUBMIT_WEEK_PLAN_TOOL], purpose: "plan", maxTokens: 8000 });
    if (res.stop_reason === "refusal") break;
    if (res.content.length > 0) messages.push({ role: "assistant", content: res.content });

    const call = firstToolUse(res);
    if (!call) {
      messages.push({ role: "user", content: "Submit the plan now by calling submit_week_plan with all 7 days." });
      continue;
    }
    const reply = (content: string): MessageParam => ({
      role: "user",
      content: [{ type: "tool_result", tool_use_id: call.id, is_error: true, content }],
    });

    const parsed = parseWeekPlan(call.input);
    if (!parsed.ok) {
      messages.push(reply(`Invalid plan:\n${parsed.error}\nFix it and call submit_week_plan again with the full week.`));
      continue;
    }
    const draft: WeekPlanDraft = {
      ...parsed.draft,
      weekStart,
      sessions: [...parsed.draft.sessions].sort((a, b) => a.date.localeCompare(b.date)),
    };
    const violations = validate(draft);
    last = { draft, violations };
    if (violations.length === 0) break;
    messages.push(reply(violationsText(violations)));
  }

  if (!last) throw new Error(`Week plan generation failed: no valid plan after ${attempts} attempt(s).`);
  return { ...last, attempts };
}

const APPLIED_LEAD: Record<Proposal["type"], string> = {
  log_session: "Logged.",
  log_weight: "Weight saved.",
  change_week: "Week updated.",
  change_goals: "Goals updated.",
  set_records: "Bests saved.",
  set_time_off: "Time off saved.",
  update_split: "Split updated.",
  replan: "New plan is up.",
};

/** Short coach line after a proposal is applied ("Saved. Bench stays at 205 next week."). */
export async function followUpAfterApply(input: {
  proposal: Proposal;
  effects: string[];
  context: CoachContext;
}): Promise<string> {
  // The effects already say what changed, so a template beats a model call here.
  if (input.proposal.type === "log_session") {
    // "Logged X" / "Marked X done" restate the card; keep only news (records) and what's next.
    const news = input.effects.filter((e) => e.startsWith("New record"));
    const after = input.proposal.log.date;
    const next = input.context.currentWeek?.sessions.find((s) => s.date > after && s.kind !== "rest" && s.status === "planned");
    const nextUp = next ? `Next up: ${weekdayName(weekdayOf(next.date))}, ${next.title}.` : null;
    return ["Saved.", ...news.map((e) => (/[.!?]$/.test(e) ? e : `${e}.`)), nextUp].filter(Boolean).join(" ");
  }
  const lead =
    input.proposal.type === "log_weight" ? `Logged ${input.proposal.entry.weightLb} lb.` : APPLIED_LEAD[input.proposal.type];
  if (input.proposal.type === "log_weight" || input.proposal.type === "set_records") return lead;
  // Mention plan changes (or a failed replan); the card already shows the rest.
  const effects = input.effects.map((e) => e.trim()).filter(Boolean);
  const planNews = effects.filter((e) => /replanned|couldn't replan/i.test(e));
  const shown = planNews.length ? planNews : effects.length === 1 ? effects : [];
  return [lead, ...shown.map((e) => (/[.!?]$/.test(e) ? e : `${e}.`))].join(" ");
}
