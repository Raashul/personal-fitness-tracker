import type { TranscribeResponse } from "@/domain/api";
import { transcribe, TranscribeError } from "@/lib/ai/transcribe";
import { handle, HttpError } from "../_lib/http";

export const maxDuration = 60;

/**
 * 16 kHz 16-bit mono WAV is 32 KB a second: 4 MiB is a bit over 2 minutes. Vercel rejects
 * request bodies over 4.5 MB before they reach this route, so stay under that.
 */
const MAX_BYTES = 4 * 1024 * 1024;

/** Body: the recording as audio/wav. Returns the transcript; nothing is stored. */
export async function POST(req: Request) {
  return handle(async () => {
    if (!req.headers.get("content-type")?.startsWith("audio/wav")) throw new HttpError(415, "Send the recording as audio/wav.");
    const wav = await req.arrayBuffer();
    if (wav.byteLength <= 44) throw new HttpError(400, "The recording is empty.");
    if (wav.byteLength > MAX_BYTES) throw new HttpError(413, "That recording is too long. Keep it under 2 minutes.");
    try {
      const text = await transcribe(wav, req.signal);
      return Response.json({ text } satisfies TranscribeResponse);
    } catch (e) {
      if (e instanceof TranscribeError) throw new HttpError(502, e.message);
      throw e;
    }
  });
}
