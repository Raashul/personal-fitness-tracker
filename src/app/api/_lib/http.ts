// Shared helpers for route handlers: JSON errors with the right status, body parsing, "today".
import "server-only";
import { z } from "zod";
import type { ApiError } from "@/domain/api";
import type { IsoDate } from "@/domain/types";
import type { Db } from "@/db/client";
import { getSettings } from "@/db/repo";
import { today } from "@/lib/dates";
import { ApplyError, CoachUnavailableError } from "@/lib/proposals/errors";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function jsonError(status: number, error: string): Response {
  return Response.json({ error } satisfies ApiError, { status });
}

/** Runs a handler body and turns thrown errors into `{ error }` responses. */
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof HttpError || e instanceof ApplyError) return jsonError(e.status, e.message);
    if (e instanceof CoachUnavailableError) {
      console.error(e.cause);
      return jsonError(502, e.message);
    }
    console.error(e);
    return jsonError(500, `Something went wrong: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** Parses and validates a JSON body; 400 with a readable message when it doesn't fit. */
export async function readBody<T>(req: Request, schema: z.ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new HttpError(400, "Request body must be JSON.");
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new HttpError(400, z.prettifyError(parsed.error));
  return parsed.data;
}

/** Today in the user's timezone (from settings). */
export async function todayFor(db: Db): Promise<IsoDate> {
  return today((await getSettings(db)).timezone);
}
