// A stand-in for OpenRouter's Anthropic Messages endpoint. The app servers point at it through
// OPENROUTER_BASE_URL, so the real /api/chat route runs end to end (stores both messages,
// supersedes older cards) and Save / Dismiss find the card in the database.
//
// Specs script it per user message: POST /__e2e/replies { userText, reply } registers what the
// coach answers when the latest user turn is exactly `userText`. Unknown text gets a plain reply.
// Week planning (submit_week_plan) always fails with a 400, so replans report "Couldn't replan".
// It also stands in for voice transcription (POST /v1/chat/completions): any WAV gets FAKE_TRANSCRIPT.
import http from "node:http";
import type { Proposal } from "@/domain/types";

export interface CoachReply {
  text: string;
  proposal?: Proposal;
}

interface MessagesRequest {
  model: string;
  tools?: Array<{ name: string }>;
  messages: Array<{ role: string; content: unknown }>;
}

function readJson(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : null);
      } catch (e) {
        reject(e);
      }
    });
    req.on("error", reject);
  });
}

function send(res: http.ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

let nextId = 0;

export const FAKE_TRANSCRIPT = "Ran 5 easy miles, felt good.";

interface CompletionsRequest {
  messages: Array<{ role: string; content: unknown }>;
}

/** The base64 WAV in the request's input_audio part, if there is one. */
function audioOf(body: CompletionsRequest): string | null {
  for (const m of body.messages) {
    if (!Array.isArray(m.content)) continue;
    for (const part of m.content as Array<{ type?: string; input_audio?: { data?: string; format?: string } }>) {
      if (part.type === "input_audio" && part.input_audio?.format === "wav") return part.input_audio.data ?? null;
    }
  }
  return null;
}

function messageFor(model: string, reply: CoachReply) {
  const id = `e2e_${++nextId}`;
  const content = reply.proposal
    ? (() => {
        const { type, ...input } = reply.proposal;
        return [{ type: "tool_use", id: `toolu_${id}`, name: type, input: { message: reply.text, ...input } }];
      })()
    : [{ type: "text", text: reply.text }];
  return {
    id: `msg_${id}`,
    type: "message",
    role: "assistant",
    model,
    content,
    stop_reason: reply.proposal ? "tool_use" : "end_turn",
    stop_sequence: null,
    usage: { input_tokens: 1, output_tokens: 1 },
  };
}

export async function startFakeCoach(port: number): Promise<() => Promise<void>> {
  const replies = new Map<string, CoachReply>();

  const server = http.createServer(async (req, res) => {
    try {
      if (req.method === "GET" && req.url === "/__e2e/health") return send(res, 200, { ok: true });
      if (req.method === "POST" && req.url === "/__e2e/replies") {
        const { userText, reply } = (await readJson(req)) as { userText: string; reply: CoachReply };
        replies.set(userText, reply);
        return send(res, 200, { ok: true });
      }
      if (req.method === "POST" && req.url === "/v1/messages") {
        const body = (await readJson(req)) as MessagesRequest;
        if (body.tools?.some((t) => t.name === "submit_week_plan")) {
          return send(res, 400, {
            type: "error",
            error: { type: "invalid_request_error", message: "The e2e fake coach does not plan weeks." },
          });
        }
        const last = body.messages.at(-1);
        const userText = typeof last?.content === "string" ? last.content : "";
        const reply = replies.get(userText) ?? { text: `(e2e fake coach: no reply scripted for "${userText}")` };
        return send(res, 200, messageFor(body.model, reply));
      }
      if (req.method === "POST" && req.url === "/v1/chat/completions") {
        const audio = audioOf((await readJson(req)) as CompletionsRequest);
        // A real WAV file starts with "RIFF", which is "UklGR" in base64.
        if (!audio?.startsWith("UklGR")) return send(res, 400, { error: { message: "Expected a WAV input_audio part." } });
        return send(res, 200, { choices: [{ message: { role: "assistant", content: FAKE_TRANSCRIPT } }] });
      }
      send(res, 404, { type: "error", error: { type: "not_found_error", message: `${req.method} ${req.url}` } });
    } catch (e) {
      send(res, 500, { type: "error", error: { type: "api_error", message: String(e) } });
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  return () => new Promise<void>((resolve) => server.close(() => resolve()));
}
