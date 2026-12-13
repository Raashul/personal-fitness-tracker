// Tool definitions: one tool per proposal type, plus submit_plan for plan generation.
// Input schemas are generated from the zod schemas in @/domain/types, so they never drift.
import { z } from "zod";
import { Proposal, WeekPlanDraft, type ProposalType } from "@/domain/types";
import type { ToolParam } from "./client";

type JsonSchema = Record<string, unknown>;

/** Drop the $schema header and zod's int-range noise (maximum: MAX_SAFE_INTEGER) to save tokens. */
function clean(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(clean);
  if (node && typeof node === "object") {
    const out: JsonSchema = {};
    for (const [k, v] of Object.entries(node)) {
      if (k === "$schema") continue;
      if ((k === "maximum" && v === Number.MAX_SAFE_INTEGER) || (k === "minimum" && v === Number.MIN_SAFE_INTEGER)) continue;
      out[k] = clean(v);
    }
    return out;
  }
  return node;
}

function objectSchema(schema: z.ZodType): { properties: Record<string, unknown>; required: string[] } & JsonSchema {
  const json = clean(z.toJSONSchema(schema)) as JsonSchema;
  return { ...json, properties: (json.properties ?? {}) as Record<string, unknown>, required: (json.required ?? []) as string[] };
}

const MESSAGE_PROP = {
  type: "string",
  description: "What you say alongside the card: one or two short, casual sentences. Include any heads-up here too.",
};

const DESCRIPTIONS: Record<ProposalType, string> = {
  log_session:
    "Propose saving a workout the user did. Call only when the log is complete (reps for every set, weights or null for bodyweight, each planned accessory marked done or skipped, run distance and time if known), or the user said skip / that's all / just save. Set plannedSessionId to the id of the planned session it fulfils (match by date from the current week plan), else null. Put the user's own words in rawText. Strength sets are one entry per set.",
  log_weight: "Propose saving a bodyweight entry in lb. Date defaults to today.",
  change_week:
    "Propose changes to one week's calendar (this week or either of the next two; weekStart = that week's Sunday): swaps, moves, replacing a session (\"run instead of legs\"), skipping (after = null makes the day rest). List only the days that change; before = the session currently planned on that date (or null), after = what it becomes. When you displace a session, slide it to a sensible open day and include that day too. Put any trainer concern in concern, else null.",
  change_goals:
    "Propose adding, updating or dropping quarter goals. add: goalId null + full goal. update: goalId of the active goal + full new goal. drop: goalId + goal null. reason = the user's own words. baseline = current best from records/logs at the time the goal is set.",
  set_records:
    "Propose saving current bests the user told you (1RMs, max pull-ups, longest run, race times in seconds, weekly mileage). source = entered unless it was a logged true max test.",
  set_time_off: "Propose marking dates as time off (inclusive start/end) so the plan leaves them free.",
  update_split:
    "Propose a new weekly split: exactly 7 days, weekday 1 = Monday .. 7 = Sunday, each with kind and title. reason = the user's words.",
  replan:
    "Propose regenerating the plan from scratch from a week through the end of the 3-week planning window (weekStart = the Sunday that starts the first week to rebuild), e.g. after a big change or when the user asks for a fresh plan. reason = short plain description.",
};

export interface ProposalTool {
  type: ProposalType;
  tool: ToolParam;
}

/** Tool name == proposal type. Each tool's input is the proposal minus `type`, plus `message`. */
export const PROPOSAL_TOOLS: ProposalTool[] = Proposal.options.map((option) => {
  const type = option.shape.type.value as ProposalType;
  const json = objectSchema(option);
  const { type: _drop, ...properties } = json.properties;
  void _drop;
  return {
    type,
    tool: {
      name: type,
      description: DESCRIPTIONS[type],
      input_schema: {
        type: "object",
        properties: { message: MESSAGE_PROP, ...properties },
        required: ["message", ...json.required.filter((r) => r !== "type")],
        additionalProperties: false,
      },
    },
  };
});

export type ParsedToolCall =
  | { ok: true; proposal: Proposal; message: string }
  | { ok: false; error: string };

/** Validate a tool call against the Proposal schema. */
export function parseProposalCall(name: string, input: unknown): ParsedToolCall {
  if (!PROPOSAL_TOOLS.some((t) => t.type === name)) return { ok: false, error: `Unknown tool "${name}".` };
  const { message, ...rest } = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const parsed = Proposal.safeParse({ ...rest, type: name });
  if (!parsed.success) return { ok: false, error: z.prettifyError(parsed.error) };
  return { ok: true, proposal: parsed.data, message: typeof message === "string" ? message.trim() : "" };
}

export const SUBMIT_PLAN = "submit_plan";

const PlanSubmission = z.object({ weeks: z.array(WeekPlanDraft).min(1) });

export const SUBMIT_PLAN_TOOL: ToolParam = {
  name: SUBMIT_PLAN,
  description:
    "Submit the complete plan for every requested week, oldest first. Each week has exactly 7 sessions, Sunday to Saturday, one per date, rest days included (kind rest, items []).",
  input_schema: { ...objectSchema(PlanSubmission), type: "object" },
};

export function parsePlan(input: unknown): { ok: true; drafts: WeekPlanDraft[] } | { ok: false; error: string } {
  const parsed = PlanSubmission.safeParse(input);
  return parsed.success ? { ok: true, drafts: parsed.data.weeks } : { ok: false, error: z.prettifyError(parsed.error) };
}
