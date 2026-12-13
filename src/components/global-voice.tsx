"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useVoice, useVoiceKeys, type Voice } from "./chat/use-voice";
import { MicIcon } from "./icons";
import { VoiceBar, VoiceErrorAlert } from "./chat/voice-bar";

/**
 * The tab bar's mic: talk to the coach from any screen. It records on the screen you're on,
 * then opens Chat, where ChatView sends the transcript straight away. The coach is told which
 * screen you started from (see VoiceOrigin), so "this goal" or "this week" makes sense to it.
 */

/** A transcript waiting for ChatView to send it. */
export interface VoiceMessage {
  id: number;
  text: string;
  /** The screen the user was on when they started talking, e.g. "Goals · Q1 2027". */
  from: string | null;
}

interface GlobalVoice {
  voice: Voice;
  /** Starts recording, remembering the screen the user is on now. */
  start: () => void;
  outbox: VoiceMessage | null;
  clearOutbox: (id: number) => void;
  setOrigin: (origin: { label: string }) => void;
  clearOrigin: (origin: { label: string }) => void;
  from: string | null;
}

const Ctx = createContext<GlobalVoice | null>(null);

function useGlobalVoice(): GlobalVoice {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useGlobalVoice needs a GlobalVoiceProvider");
  return ctx;
}

export function GlobalVoiceProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [outbox, setOutbox] = useState<VoiceMessage | null>(null);
  const [from, setFrom] = useState<string | null>(null);
  const origin = useRef<{ label: string } | null>(null);
  const fromRef = useRef<string | null>(null);
  const nextId = useRef(0);

  const onText = useCallback(
    (text: string) => {
      setOutbox({ id: ++nextId.current, text, from: fromRef.current });
      if (window.location.pathname !== "/chat") router.push("/chat");
    },
    [router],
  );
  const voice = useVoice(onText);
  useVoiceKeys(voice);
  const { start: startVoice } = voice;

  const start = useCallback(() => {
    fromRef.current = origin.current?.label ?? null;
    setFrom(fromRef.current);
    void startVoice();
  }, [startVoice]);

  const clearOutbox = useCallback((id: number) => setOutbox((o) => (o?.id === id ? null : o)), []);
  const setOrigin = useCallback((o: { label: string }) => {
    origin.current = o;
  }, []);
  const clearOrigin = useCallback((o: { label: string }) => {
    if (origin.current === o) origin.current = null;
  }, []);

  const value = useMemo<GlobalVoice>(
    () => ({ voice, start, outbox, from, clearOutbox, setOrigin, clearOrigin }),
    [voice, start, outbox, from, clearOutbox, setOrigin, clearOrigin],
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      <GlobalVoiceOverlay voice={voice} from={from} />
    </Ctx.Provider>
  );
}

function GlobalVoiceOverlay({ voice, from }: { voice: Voice; from: string | null }) {
  if (voice.phase === "idle" && !voice.error) return null;
  return (
    <div className="fixed inset-x-0 bottom-[calc(var(--tabbar-h)+var(--safe-bottom)+10px)] z-30 mx-auto flex max-w-[430px] flex-col gap-2 px-3">
      {voice.error ? (
        <div className="rounded-2xl border border-warn-line bg-warn-surface px-4 py-3 shadow-lg shadow-black/50">
          <VoiceErrorAlert voice={voice} />
        </div>
      ) : null}
      {voice.phase !== "idle" ? (
        <>
          {from ? (
            <p className="self-start rounded-full border border-line bg-bg px-3 py-0.5 text-xs text-muted">From {from}</p>
          ) : null}
          <VoiceBar voice={voice} className="shadow-lg shadow-black/60" />
        </>
      ) : null}
    </div>
  );
}

/** What ChatView sends: the latest transcript from the tab bar's mic. */
export function useVoiceOutbox() {
  const { outbox, clearOutbox } = useGlobalVoice();
  return { outbox, clearOutbox };
}

/** Rendered by a screen to tell the coach what the user is looking at, e.g. "Goals · Q1 2027". */
export function VoiceOrigin({ label }: { label: string }) {
  const { setOrigin, clearOrigin } = useGlobalVoice();
  useEffect(() => {
    const o = { label };
    setOrigin(o);
    return () => clearOrigin(o);
  }, [label, setOrigin, clearOrigin]);
  return null;
}

/** The mic in the middle of the tab bar. Tap to talk; tap again (or ✓) when done. */
export function TalkButton() {
  const { voice, start } = useGlobalVoice();
  if (!voice.supported) return null;
  const recording = voice.phase === "recording";
  const busy = voice.phase === "starting" || voice.phase === "transcribing";
  return (
    <button
      type="button"
      onClick={() => (recording ? void voice.accept() : start())}
      disabled={busy}
      aria-label={recording ? "Done talking" : "Talk to the coach"}
      title={recording ? "Done (Enter)" : "Talk to the coach"}
      className={`-mt-5 flex size-14 items-center justify-center rounded-full shadow-[0_0_0_6px_var(--color-bg)] transition-colors disabled:opacity-60 ${
        recording ? "bg-ink text-bg" : "bg-accent text-on-accent"
      }`}
    >
      <MicIcon width={24} height={24} />
    </button>
  );
}
