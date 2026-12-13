"use client";

import { useEffect, useRef, useState } from "react";

const BARS = 32;

/**
 * A scrolling waveform of the mic level, so it's obvious it hears you. Bars are updated through
 * refs, not state, so nothing re-renders each frame. Flat bars when there's no analyser yet.
 */
export function VoiceLevel({ analyser }: { analyser: AnalyserNode | null }) {
  const bars = useRef<Array<HTMLSpanElement | null>>([]);

  useEffect(() => {
    if (!analyser) return;
    const samples = new Uint8Array(analyser.fftSize);
    const history = new Array<number>(BARS).fill(0);
    let frame = 0;
    let last = 0;
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      if (now - last < 60) return; // ~16 updates a second reads as a scrolling waveform
      last = now;
      analyser.getByteTimeDomainData(samples);
      let sum = 0;
      for (const s of samples) sum += ((s - 128) / 128) ** 2;
      history.shift();
      history.push(Math.min(1, Math.sqrt(sum / samples.length) * 6));
      history.forEach((v, i) => {
        const el = bars.current[i];
        if (el) el.style.transform = `scaleY(${0.1 + v * 0.9})`;
      });
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [analyser]);

  return (
    <div aria-hidden className="flex h-8 min-w-0 flex-1 items-center justify-center gap-[3px] overflow-hidden">
      {Array.from({ length: BARS }, (_, i) => (
        <span
          key={i}
          ref={(el) => {
            bars.current[i] = el;
          }}
          className="h-full w-[3px] shrink-0 origin-center scale-y-[0.1] rounded-full bg-ink/70 transition-transform duration-75"
        />
      ))}
    </div>
  );
}

/** m:ss since `startedAt`, ticking once a second. */
export function Elapsed({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(startedAt);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, []);
  const s = Math.max(0, Math.floor((now - startedAt) / 1000));
  return (
    <span className="num w-10 shrink-0 text-right text-sm text-muted">{`${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`}</span>
  );
}
