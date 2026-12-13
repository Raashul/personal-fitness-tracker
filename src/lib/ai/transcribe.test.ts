import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanTranscript, transcribe, TranscribeError } from "./transcribe";

const wav = new Uint8Array([82, 73, 70, 70, 0, 0]).buffer; // "RIFF.."

describe("transcribe", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("OPENROUTER_API_KEY", "test-key");
    vi.stubEnv("OPENROUTER_BASE_URL", "https://or.test/api");
    fetchMock.mockReset();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("sends the WAV as an input_audio part to chat completions and returns the cleaned text", async () => {
    fetchMock.mockResolvedValue(Response.json({ choices: [{ message: { content: '"Did bench, 205 for 5."' } }] }));
    expect(await transcribe(wav)).toBe("Did bench, 205 for 5.");

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://or.test/api/v1/chat/completions");
    expect(init.headers.Authorization).toBe("Bearer test-key");
    const body = JSON.parse(init.body);
    expect(body.model).toBe("google/gemini-3.1-flash-lite");
    expect(body.messages[1].content[0]).toEqual({ type: "input_audio", input_audio: { data: "UklGRgAA", format: "wav" } });
  });

  it("turns a provider error into a TranscribeError without leaking its details", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fetchMock.mockResolvedValue(Response.json({ error: { message: "secret upstream detail" } }, { status: 400 }));
    await expect(transcribe(wav)).rejects.toThrow(new TranscribeError("Transcription failed. Try again."));
  });

  it("needs the OpenRouter key", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "");
    await expect(transcribe(wav)).rejects.toThrow(/OPENROUTER_API_KEY is not set/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("cleanTranscript", () => {
  it("drops a label or wrapping quotes a model adds", () => {
    expect(cleanTranscript("Transcript: ran 5 miles")).toBe("ran 5 miles");
    expect(cleanTranscript("  “ran 5 miles”  ")).toBe("ran 5 miles");
    expect(cleanTranscript("")).toBe("");
  });
});
