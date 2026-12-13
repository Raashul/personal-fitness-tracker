import type { ApiError } from "@/domain/api";

/** The `error` field of an ApiError body, or a generic message. */
export async function readError(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as Partial<ApiError>;
    if (typeof body.error === "string" && body.error) return body.error;
  } catch {
    // not JSON
  }
  return res.status >= 500 ? "The coach hit an error. Try again." : "Something went wrong. Try again.";
}
