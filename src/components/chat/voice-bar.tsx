"use client";

import { CheckIcon, XIcon } from "../icons";
import type { Voice } from "./use-voice";
import { Elapsed, VoiceLevel } from "./voice-level";

/** The voice error, if any. Retry sends the kept recording again. */
export function VoiceErrorAlert({ voice, className = "" }: { voice: Voice; className?: string }) {
  if (!voice.error) return null;
  return (
    <p role="alert" className={`flex items-start gap-3 text-sm text-warn ${className}`}>
      <span className="flex-1">{voice.error.message}</span>
      {voice.error.canRetry ? (
        <button type="button" onClick={voice.retry} className="shrink-0 font-medium text-ink underline-offset-4 hover:underline">
          Retry
        </button>
      ) : null}
      <button type="button" onClick={voice.clearError} className="shrink-0 text-muted underline-offset-4 hover:underline">
        Dismiss
      </button>
    </p>
  );
}

/** ✗ · waveform and timer (or a status line) · ✓, while voice input is active. */
export function VoiceBar({ voice, className = "" }: { voice: Voice; className?: string }) {
  return (
    <div
      role="group"
      aria-label="Voice input"
      className={`flex items-center gap-2 rounded-3xl border border-accent-line bg-surface p-1.5 ${className}`}
    >
      <button
        type="button"
        onClick={voice.cancel}
        aria-label="Cancel voice input"
        title="Cancel (Esc)"
        className="flex size-11 shrink-0 items-center justify-center rounded-full text-muted hover:bg-line hover:text-ink"
      >
        <XIcon width={20} height={20} />
      </button>
      {voice.phase === "recording" ? (
        <>
          <VoiceLevel analyser={voice.analyser} />
          <Elapsed startedAt={voice.startedAt} />
        </>
      ) : (
        <p role="status" className="flex flex-1 items-center justify-center gap-2 text-sm text-muted">
          {voice.phase === "transcribing" ? <Spinner /> : null}
          {voice.phase === "transcribing" ? "Transcribing…" : "Waiting for the microphone…"}
        </p>
      )}
      <button
        type="button"
        onClick={() => void voice.accept()}
        disabled={voice.phase !== "recording"}
        aria-label="Use what I said"
        title="Done (Enter)"
        className="flex size-11 shrink-0 items-center justify-center rounded-full bg-accent text-on-accent disabled:opacity-40"
      >
        <CheckIcon width={20} height={20} strokeWidth={2.4} />
      </button>
    </div>
  );
}

function Spinner() {
  return <span aria-hidden className="size-4 animate-spin rounded-full border-2 border-line border-t-ink" />;
}
