// HTTP contract between the UI (client components) and route handlers in src/app/api.
// Server components read data through src/db/repo.ts directly, not through these routes.
import { z } from "zod";
import type { ChatMessage } from "./types";

/** POST /api/chat */
export const ChatRequest = z.object({
  text: z.string().trim().min(1).max(4000),
  /** The screen the user was on when they started talking, e.g. "Goals · Q1 2027". */
  from: z.string().trim().min(1).max(120).optional(),
});
export type ChatRequest = z.infer<typeof ChatRequest>;
/** The stored user message followed by the coach's reply. */
export interface ChatResponse {
  messages: ChatMessage[];
}

/** GET /api/chat?before=<iso>&limit=<n> — oldest first. */
export interface ChatHistoryResponse {
  messages: ChatMessage[];
}

/** POST /api/proposals/[messageId]/apply  — body: none. */
export interface ApplyProposalResponse {
  message: ChatMessage; // proposalStatus = "applied"
  /** Coach follow-up after applying, e.g. "Saved. Bench stays at 205 next week." Already stored. */
  followUp: ChatMessage | null;
}

/** POST /api/proposals/[messageId]/dismiss — body: none. */
export interface DismissProposalResponse {
  message: ChatMessage; // proposalStatus = "dismissed"
}

/** POST /api/login */
export const LoginRequest = z.object({ password: z.string().min(1) });
export type LoginRequest = z.infer<typeof LoginRequest>;

/** POST /api/logout — clears the session cookie. */

/** GET|POST /api/cron/weekly — Authorization: Bearer $CRON_SECRET. Replans next week and the two after it; planId is next week's. */
export interface CronWeeklyResponse {
  weekStart: string;
  planId: string;
}

/** Error body for any non-2xx response. */
/** POST /api/transcribe: the voice recording's transcript. */
export interface TranscribeResponse {
  text: string;
}

export interface ApiError {
  error: string;
}
