import { ChatRequest, type ChatHistoryResponse, type ChatResponse } from "@/domain/api";
import { Proposal } from "@/domain/types";
import { getDb } from "@/db/client";
import { addMessage, buildCoachContext, listMessages, supersedePendingProposals } from "@/db/repo";
import { runChatTurn } from "@/lib/ai";
import { callCoach } from "@/lib/proposals/errors";
import { handle, HttpError, readBody, todayFor } from "../_lib/http";

export const maxDuration = 60;

/** Messages of prior conversation sent to the coach each turn. */
const HISTORY_LIMIT = 40;

export async function POST(req: Request) {
  return handle(async () => {
    const { text, from } = await readBody(req, ChatRequest);
    const db = await getDb();
    const today = await todayFor(db);
    const history = await listMessages(db, { limit: HISTORY_LIMIT });
    const context = await buildCoachContext(db, today);
    const turn = await callCoach(() => runChatTurn({ text, from, history, context }));
    // Store the user's message only once the coach answered, so a client retry after a failure doesn't duplicate it.
    const userMessage = await addMessage(db, { role: "user", text, proposal: null });

    const parsed = turn.proposal ? Proposal.safeParse(turn.proposal) : null;
    if (parsed && !parsed.success) console.error("Coach returned an invalid proposal; dropped it.", parsed.error);
    const reply = await addMessage(db, { role: "assistant", text: turn.text, proposal: parsed?.success ? parsed.data : null });
    await supersedePendingProposals(db, reply);

    return Response.json({ messages: [userMessage, reply] } satisfies ChatResponse);
  });
}

export async function GET(req: Request) {
  return handle(async () => {
    const params = new URL(req.url).searchParams;
    const before = params.get("before") ?? undefined;
    if (before && Number.isNaN(Date.parse(before))) throw new HttpError(400, "`before` must be an ISO timestamp.");
    const limit = Number(params.get("limit") ?? 50);
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new HttpError(400, "`limit` must be 1–200.");
    const db = await getDb();
    const messages = await listMessages(db, { before, limit });
    return Response.json({ messages } satisfies ChatHistoryResponse);
  });
}
