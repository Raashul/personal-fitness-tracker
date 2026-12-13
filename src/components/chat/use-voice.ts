"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { TranscribeResponse } from "@/domain/api";
import { readError } from "./read-error";
import { recordingToWav } from "./wav";

/**
 * Voice input the way Claude and ChatGPT do it: the app records the mic itself and the server
 * transcribes the recording. Works in any browser with a microphone (Brave and Firefox
 * included), unlike the browser's own speech recognition.
 *
 * idle → starting (waiting for mic permission) → recording → transcribing → idle.
 * `accept()` sends the recording and hands the text to `onText`; `cancel()` throws it away.
 */
export type VoicePhase = "idle" | "starting" | "recording" | "transcribing";

export interface VoiceError {
  message: string;
  /** The recording is kept, so the user can try transcribing it again. */
  canRetry: boolean;
}

/** Long recordings are cut here and transcribed (the server takes a bit over 2 minutes). */
export const MAX_RECORDING_MS = 2 * 60 * 1000;

const noopSubscribe = () => () => {};
const hasRecorder = () =>
  typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined";

interface Session {
  stream: MediaStream;
  ctx: AudioContext;
  recorder: MediaRecorder;
  chunks: Blob[];
  limit: ReturnType<typeof setTimeout>;
}

export function useVoice(onText: (text: string) => void) {
  const supported = useSyncExternalStore(noopSubscribe, hasRecorder, () => false);
  const [phase, setPhase] = useState<VoicePhase>("idle");
  const [error, setError] = useState<VoiceError | null>(null);
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  const [startedAt, setStartedAt] = useState(0);

  const session = useRef<Session | null>(null);
  const cancelled = useRef(false); // set by cancel() while starting, before a session exists
  const pending = useRef<AbortController | null>(null);
  const lastWav = useRef<ArrayBuffer | null>(null);
  const onTextRef = useRef(onText);
  useEffect(() => {
    onTextRef.current = onText;
  });

  /** Releases the mic and audio graph. Returns the recording made so far, if any. */
  const release = useCallback(async (keep: boolean): Promise<Blob | null> => {
    const s = session.current;
    session.current = null;
    setAnalyser(null);
    if (!s) return null;
    clearTimeout(s.limit);
    const stopped =
      s.recorder.state === "inactive"
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            s.recorder.onstop = () => resolve();
            s.recorder.stop();
          });
    await stopped;
    s.stream.getTracks().forEach((t) => t.stop());
    void s.ctx.close();
    return keep && s.chunks.length ? new Blob(s.chunks, { type: s.recorder.mimeType }) : null;
  }, []);

  const send = useCallback(async (wav: ArrayBuffer) => {
    setPhase("transcribing");
    const controller = new AbortController();
    pending.current = controller;
    try {
      const res = await fetch("/api/transcribe", {
        method: "POST",
        headers: { "Content-Type": "audio/wav" },
        body: wav,
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(await readError(res));
      const { text } = (await res.json()) as TranscribeResponse;
      lastWav.current = null;
      if (text.trim()) onTextRef.current(text.trim());
      else setError({ message: "Didn't catch anything. Try again a little closer to the mic.", canRetry: false });
    } catch (e) {
      if (controller.signal.aborted) return;
      const message = e instanceof Error ? e.message : String(e);
      setError({
        message: message.startsWith("Failed to fetch") ? "Couldn't reach the app. Check your connection." : message,
        canRetry: true,
      });
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setPhase("idle");
      }
    }
  }, []);

  const accept = useCallback(async () => {
    if (!session.current) return;
    const recording = await release(true);
    if (!recording) {
      setPhase("idle");
      setError({ message: "That was too short to hear anything. Tap the mic and talk, then tap ✓.", canRetry: false });
      return;
    }
    setPhase("transcribing");
    let wav: ArrayBuffer;
    try {
      wav = await recordingToWav(recording);
    } catch {
      setPhase("idle");
      setError({ message: "Couldn't read the recording. Try again.", canRetry: false });
      return;
    }
    if (cancelled.current) return; // cancelled while converting
    lastWav.current = wav;
    await send(wav);
  }, [release, send]);

  const start = useCallback(async () => {
    if (session.current || pending.current) return;
    cancelled.current = false;
    setError(null);
    lastWav.current = null;
    setPhase("starting");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (e) {
      setPhase("idle");
      const name = e instanceof DOMException ? e.name : "";
      setError({
        message:
          name === "NotAllowedError" || name === "SecurityError"
            ? "Microphone access is blocked. Allow it for this site (the icon at the left of the address bar), then try again."
            : name === "NotFoundError"
              ? "No microphone found."
              : "Couldn't start the microphone. Try again.",
        canRetry: false,
      });
      return;
    }
    if (cancelled.current) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    const ctx = new AudioContext();
    const node = ctx.createAnalyser();
    node.fftSize = 512;
    ctx.createMediaStreamSource(stream).connect(node);
    const recorder = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    recorder.start(1000);
    session.current = { stream, ctx, recorder, chunks, limit: setTimeout(() => void accept(), MAX_RECORDING_MS) };
    setAnalyser(node);
    setStartedAt(Date.now());
    setPhase("recording");
  }, [accept]);

  const cancel = useCallback(() => {
    cancelled.current = true;
    pending.current?.abort();
    pending.current = null;
    lastWav.current = null;
    void release(false);
    setPhase("idle");
  }, [release]);

  const retry = useCallback(() => {
    const wav = lastWav.current;
    if (!wav || pending.current) return;
    setError(null);
    void send(wav);
  }, [send]);

  const clearError = useCallback(() => {
    lastWav.current = null;
    setError(null);
  }, []);

  useEffect(
    () => () => {
      pending.current?.abort();
      void release(false);
    },
    [release],
  );

  return { supported, phase, error, analyser, startedAt, start, accept, cancel, retry, clearError };
}

export type Voice = ReturnType<typeof useVoice>;

/** While voice input is active: Enter finishes the recording, Escape throws it away. */
export function useVoiceKeys({ phase, accept, cancel }: Pick<Voice, "phase" | "accept" | "cancel">) {
  useEffect(() => {
    if (phase === "idle") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        cancel();
      } else if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        if (phase === "recording") void accept();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, accept, cancel]);
}
