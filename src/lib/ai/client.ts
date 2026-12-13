// Model access for the coach, through OpenRouter's Anthropic-compatible Messages endpoint
// (POST https://openrouter.ai/api/v1/messages, Bearer auth). The official Anthropic SDK
// talks to it with a different baseURL, so tool use and prompt caching work unchanged.
// The client is injectable so tests never hit the network.
import "server-only";
import Anthropic from "@anthropic-ai/sdk";

export type CreateParams = Anthropic.Messages.MessageCreateParamsNonStreaming;
export type ClaudeMessage = Anthropic.Messages.Message;
export type MessageParam = Anthropic.Messages.MessageParam;
export type TextBlockParam = Anthropic.Messages.TextBlockParam;
export type ToolParam = Anthropic.Messages.Tool;

/** The slice of the SDK client the coach uses. A real `Anthropic` instance satisfies it. */
export interface CoachClient {
  messages: { create(params: CreateParams): PromiseLike<ClaudeMessage> };
}

const OPENROUTER_BASE_URL = "https://openrouter.ai/api"; // the SDK appends /v1/messages
const DEFAULT_MODEL = "anthropic/claude-sonnet-5.5"; // override with OPENROUTER_MODEL

let injected: CoachClient | null = null;
let real: CoachClient | null = null;

/** Replace the client (tests), or pass null to go back to the real one. */
export function setAnthropicClient(client: CoachClient | null): void {
  injected = client;
}

function getClient(): CoachClient {
  if (injected) return injected;
  if (!real) {
    const key = process.env.OPENROUTER_API_KEY;
    if (!key) {
      throw new Error("OPENROUTER_API_KEY is not set. Add it to .env.local to use the AI coach.");
    }
    real = new Anthropic({
      baseURL: process.env.OPENROUTER_BASE_URL || OPENROUTER_BASE_URL,
      authToken: key, // OpenRouter wants Authorization: Bearer, not x-api-key
      apiKey: null,
      defaultHeaders: { "X-Title": "Coach (personal fitness tracker)" },
      // Matches the routes' maxDuration. An explicit timeout also stops the SDK from refusing
      // non-streaming calls with a large max_tokens, which multi-week plans need.
      timeout: 300_000,
    });
  }
  return real;
}

/** OpenRouter model slug. Chat turns and weekly planning can use different models. */
export function coachModel(purpose: "chat" | "plan" = "chat"): string {
  const chat = process.env.OPENROUTER_MODEL || DEFAULT_MODEL;
  return purpose === "plan" ? process.env.OPENROUTER_PLAN_MODEL || chat : chat;
}

/** One Messages call: at most one tool call per turn, tool_choice auto (the model asks or calls a tool). */
export async function callClaude(input: {
  system: TextBlockParam[];
  messages: MessageParam[];
  tools: ToolParam[];
  purpose: "chat" | "plan";
  maxTokens: number;
}): Promise<ClaudeMessage> {
  return getClient().messages.create({
    model: coachModel(input.purpose),
    max_tokens: input.maxTokens,
    system: input.system,
    tools: input.tools,
    tool_choice: { type: "auto", disable_parallel_tool_use: true },
    messages: input.messages,
  });
}

export function textOf(message: ClaudeMessage): string {
  return message.content
    .flatMap((b) => (b.type === "text" ? [b.text] : []))
    .join("\n")
    .trim();
}

export function firstToolUse(message: ClaudeMessage): Anthropic.Messages.ToolUseBlock | null {
  for (const b of message.content) if (b.type === "tool_use") return b;
  return null;
}
