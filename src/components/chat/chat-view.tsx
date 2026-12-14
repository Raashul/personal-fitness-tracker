"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import type { ChatHistoryResponse, ChatRequest, ChatResponse } from "@/domain/api";
import type { ChatMessage } from "@/domain/types";
import { useVoiceOutbox } from "../global-voice";
import { MicIcon, SendIcon } from "../icons";
import { ProposalCard } from "./proposal-card";
import type { ProposalLookups } from "./proposal-bodies";
import { readError } from "./read-error";
import { useVoice, useVoiceKeys } from "./use-voice";
import { VoiceBar, VoiceErrorAlert } from "./voice-bar";

type LocalMessage = ChatMessage & { failed?: string; from?: string };

const EARLIER_PAGE = 30;
const DEFAULT_PLACEHOLDER = "Tell the coach anything…";
const FIX_HINT = "What should change? e.g. “last set was 5, not 4”";

/** Shown when there is no history. Client-only, never stored. */
const INTRO = `Hey, I'm your coach. To build your plan I need a starting point:

• Bench and squat 1RM
• Max strict pull-ups
• Recent run times (any distance)
• Current weight

Then tell me what you want to hit this quarter, like “bench 235, half under 1:45”. Rough numbers are fine.`;

export function ChatView({
  initialMessages,
  hasEarlier: initialHasEarlier,
  lookups,
  prefill,
  top,
}: {
  initialMessages: ChatMessage[];
  hasEarlier: boolean;
  lookups: ProposalLookups;
  prefill: string;
  /** Rendered above the messages (the "Today's plan" card). */
  top?: ReactNode;
}) {
  const router = useRouter();
  const [messages, setMessages] = useState<LocalMessage[]>(initialMessages);
  const [input, setInput] = useState(prefill);
  const [sending, setSending] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const localId = useRef(0);
  const firstScroll = useRef(true);
  const { setSentinel, ...earlier } = useEarlierMessages(messages, setMessages, initialHasEarlier);

  // Keyed on the newest message, so prepending earlier history doesn't jump to the bottom.
  const lastId = messages.at(-1)?.id;
  useEffect(() => {
    endRef.current?.scrollIntoView({
      block: "end",
      behavior: firstScroll.current ? "auto" : "smooth",
    });
    firstScroll.current = false;
  }, [lastId, sending]);

  useEffect(() => {
    if (prefill) focusInput(inputRef.current);
  }, [prefill]);

  // The transcript goes in the box to review or edit; Enter (or Send) sends it.
  const addTranscript = useCallback((text: string) => {
    setInput((prev) => (prev.trim() ? `${prev.trimEnd()} ${text}` : text));
    requestAnimationFrame(() => {
      resize(inputRef.current);
      focusInput(inputRef.current);
    });
  }, []);
  const voice = useVoice(addTranscript);
  const voiceActive = voice.phase !== "idle";
  useVoiceKeys(voice);

  async function send(text: string, retryId?: string, from?: string) {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    const id = retryId ?? `local-${++localId.current}`;
    const optimistic: LocalMessage = {
      id,
      role: "user",
      text: trimmed,
      proposal: null,
      proposalStatus: null,
      createdAt: new Date().toISOString(),
      from,
    };
    setMessages((m) => (retryId ? m.map((x) => (x.id === retryId ? optimistic : x)) : [...m, optimistic]));
    if (!retryId) {
      setInput("");
      resize(inputRef.current, true);
    }
    setHint(null);
    setSending(true);
    try {
      const body: ChatRequest = { text: trimmed, from };
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      if (!res.ok) throw new Error(await readError(res));
      const data = (await res.json()) as ChatResponse;
      // The server dismisses older pending cards of the same type when a new one arrives; mirror that here.
      const newTypes = new Set(
        data.messages.flatMap((x) => (x.proposalStatus === "pending" && x.proposal ? [x.proposal.type] : [])),
      );
      setMessages((m) => [
        ...m
          .filter((x) => x.id !== id)
          .map((x) =>
            x.proposalStatus === "pending" && x.proposal && newTypes.has(x.proposal.type)
              ? { ...x, proposalStatus: "dismissed" as const }
              : x,
          ),
        ...data.messages,
      ]);
      router.refresh();
    } catch (e) {
      const reason = e instanceof TypeError ? "No connection." : e instanceof Error ? e.message : "Not sent.";
      setMessages((m) => m.map((x) => (x.id === id ? { ...x, failed: reason } : x)));
    } finally {
      setSending(false);
    }
  }

  // What the tab bar's mic recorded, on this page or another one, is sent as soon as nothing else is sending.
  const { outbox, clearOutbox } = useVoiceOutbox();
  const sentOutbox = useRef(0);
  useEffect(() => {
    if (!outbox || sending || outbox.id <= sentOutbox.current) return;
    sentOutbox.current = outbox.id;
    clearOutbox(outbox.id);
    void send(outbox.text, undefined, outbox.from ?? undefined);
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void send(input);
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send(input);
    }
  }

  function onResolved(updated: ChatMessage, followUp: ChatMessage | null) {
    setMessages((m) => {
      const next = m.map((x) => (x.id === updated.id ? updated : x));
      return followUp && !next.some((x) => x.id === followUp.id) ? [...next, followUp] : next;
    });
  }

  function onFix() {
    setHint(FIX_HINT);
    focusInput(inputRef.current);
  }

  return (
    <div className="flex flex-1 flex-col">
      <div className="flex flex-1 flex-col gap-4 px-5 pb-4">
        {top}
        <div role="log" aria-live="polite" aria-label="Conversation" className="flex flex-col gap-4">
          {earlier.hasEarlier ? (
            <button
              ref={setSentinel}
              type="button"
              onClick={() => void earlier.load()}
              disabled={earlier.loading}
              className="min-h-11 self-center text-sm text-muted underline-offset-4 hover:underline disabled:opacity-50"
            >
              {earlier.loading ? "Loading…" : earlier.error ?? "Show earlier messages"}
            </button>
          ) : null}
          {messages.length === 0 ? <CoachText text={INTRO} /> : null}
          {messages.map((m) =>
            m.role === "user" ? (
              <UserBubble key={m.id} message={m} onRetry={() => send(m.text, m.id, m.from)} retryDisabled={sending} />
            ) : (
              <div key={m.id} className="flex flex-col">
                {m.text ? <CoachText text={m.text} /> : null}
                {m.proposal ? (
                  <ProposalCard message={m} proposal={m.proposal} lookups={lookups} onResolved={onResolved} onFix={onFix} />
                ) : null}
              </div>
            ),
          )}
          {sending ? <Typing /> : null}
        </div>
        <div ref={endRef} />
      </div>

      <form
        onSubmit={onSubmit}
        className="sticky bottom-[calc(var(--tabbar-h)+var(--safe-bottom))] z-10 border-t border-line bg-bg/95 px-3 py-2.5 backdrop-blur"
      >
        <VoiceErrorAlert voice={voice} className="px-2 pb-2" />
        {voiceActive ? (
          <VoiceBar voice={voice} />
        ) : (
          <div className="flex items-end gap-2 rounded-3xl border border-line bg-surface py-1.5 pl-4 pr-1.5 focus-within:border-accent-line">
            <label htmlFor="chat-input" className="sr-only">
              Message the coach
            </label>
            <textarea
              id="chat-input"
              ref={inputRef}
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                resize(e.target);
              }}
              onKeyDown={onKeyDown}
              placeholder={hint ?? DEFAULT_PLACEHOLDER}
              rows={1}
              enterKeyHint="send"
              autoComplete="off"
              className="max-h-40 min-h-9 flex-1 resize-none bg-transparent py-1.5 text-base leading-6 text-ink placeholder:text-label focus:outline-none"
            />
            {voice.supported ? (
              <button
                type="button"
                onClick={() => void voice.start()}
                disabled={sending}
                aria-label="Dictate"
                title="Talk instead of typing"
                className="flex size-11 shrink-0 items-center justify-center rounded-full text-muted hover:text-ink disabled:opacity-30"
              >
                <MicIcon width={20} height={20} />
              </button>
            ) : null}
            <button
              type="submit"
              aria-label="Send"
              disabled={!input.trim() || sending}
              className="flex size-11 shrink-0 items-center justify-center rounded-full bg-accent text-on-accent transition-opacity disabled:opacity-30"
            >
              <SendIcon width={20} height={20} strokeWidth={2.2} />
            </button>
          </div>
        )}
      </form>
    </div>
  );
}

/**
 * Loads older history when the top of the conversation scrolls into view, keeping the
 * messages on screen where they were while the older ones are prepended above them.
 */
function useEarlierMessages(
  messages: LocalMessage[],
  setMessages: React.Dispatch<React.SetStateAction<LocalMessage[]>>,
  initialHasEarlier: boolean,
) {
  const [hasEarlier, setHasEarlier] = useState(initialHasEarlier);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentinel, setSentinel] = useState<HTMLButtonElement | null>(null);
  const oldest = messages.find((m) => !m.id.startsWith("local-"))?.createdAt;

  const load = useCallback(async () => {
    if (loading || !oldest) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/chat?before=${encodeURIComponent(oldest)}&limit=${EARLIER_PAGE}`);
      if (!res.ok) throw new Error(await readError(res));
      const data = (await res.json()) as ChatHistoryResponse;
      const fromBottom = document.documentElement.scrollHeight - window.scrollY;
      flushSync(() => setMessages((m) => [...data.messages, ...m]));
      window.scrollTo({ top: document.documentElement.scrollHeight - fromBottom });
      setHasEarlier(data.messages.length === EARLIER_PAGE);
    } catch (e) {
      setError(e instanceof Error ? `${e.message} Tap to retry.` : "Couldn't load. Tap to retry.");
    } finally {
      setLoading(false);
    }
  }, [loading, oldest, setMessages]);

  useEffect(() => {
    if (!sentinel || !hasEarlier || error) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && void load(), { rootMargin: "400px 0px 0px 0px" });
    io.observe(sentinel);
    return () => io.disconnect();
  }, [sentinel, hasEarlier, error, load]);

  return { hasEarlier, loading, error, load, setSentinel };
}

function focusInput(el: HTMLTextAreaElement | null) {
  if (!el) return;
  el.focus();
  const end = el.value.length;
  el.setSelectionRange(end, end);
}

function resize(el: HTMLTextAreaElement | null, reset = false) {
  if (!el) return;
  el.style.height = "auto";
  if (!reset) el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
}

function CoachText({ text }: { text: string }) {
  return <p className="max-w-[92%] whitespace-pre-wrap text-[15px] leading-relaxed text-ink">{text}</p>;
}

function UserBubble({ message, onRetry, retryDisabled }: { message: LocalMessage; onRetry: () => void; retryDisabled: boolean }) {
  return (
    <div className="flex flex-col items-end gap-1">
      <p
        className={`max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md border px-4 py-2.5 text-[15px] leading-relaxed ${
          message.failed ? "border-warn-line bg-warn-surface text-ink" : "border-line bg-surface text-ink"
        }`}
      >
        {message.text}
      </p>
      {message.failed ? (
        <p role="alert" className="flex items-center gap-2 text-xs text-warn">
          {message.failed}
          <button
            type="button"
            onClick={onRetry}
            disabled={retryDisabled}
            className="min-h-11 px-2 font-semibold underline underline-offset-4 disabled:opacity-50"
          >
            Retry
          </button>
        </p>
      ) : null}
    </div>
  );
}

function Typing() {
  return (
    <div role="status" aria-label="Coach is typing" className="flex h-6 items-center gap-1 text-muted">
      <span className="typing-dot size-1.5 rounded-full bg-current" />
      <span className="typing-dot size-1.5 rounded-full bg-current" />
      <span className="typing-dot size-1.5 rounded-full bg-current" />
    </div>
  );
}
