// Errors that carry an HTTP status, so route handlers can map them without guessing.

/** A request that cannot be applied as given (bad ids, dates outside the week…). */
export class ApplyError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "ApplyError";
    this.status = status;
  }
}

/** The AI coach failed (missing OPENROUTER_API_KEY, network, bad output). Maps to 502. */
export class CoachUnavailableError extends Error {
  readonly status = 502;
  constructor(cause: unknown) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    super(`The coach is unavailable right now: ${detail}`);
    this.name = "CoachUnavailableError";
    this.cause = cause;
  }
}

/** Runs an AI call, turning any failure into CoachUnavailableError. */
export async function callCoach<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof CoachUnavailableError) throw e;
    throw new CoachUnavailableError(e);
  }
}
