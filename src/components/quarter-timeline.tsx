import type { IsoDate, QuarterId } from "@/domain/types";
import { addDays, daysBetween, quarterWeeks } from "@/lib/dates";
import { formatShortDate } from "./format";

export interface TimelineMarker {
  date: IsoDate;
  label: string;
  tone: "accent" | "warn";
}

const MARKER_TONE = {
  accent: { mark: "bg-accent", text: "text-accent" },
  warn: { mark: "bg-warn", text: "text-warn" },
};

/** Markers this close (share of the quarter) would overlap their labels. */
const MIN_GAP = 0.25;

/**
 * The goal's quarter as a line: elapsed time filled, a solid ◆ at the attempt (planned or projected)
 * and a grey ◇ at the last training week, where the quarter test goes.
 */
export function QuarterTimeline({
  quarter,
  today,
  attempt,
  lastWeekLabel = "quarter test",
}: {
  quarter: QuarterId;
  today: IsoDate;
  attempt: TimelineMarker | null;
  lastWeekLabel?: string;
}) {
  const weeks = quarterWeeks(quarter);
  const [start, lastWeek] = [weeks[0], weeks[weeks.length - 1]];
  const end = addDays(lastWeek, 6);
  const at = (d: IsoDate) => Math.min(1, Math.max(0, daysBetween(start, d) / daysBetween(start, end)));
  const pct = (x: number) => `${Math.round(x * 1000) / 10}%`;
  const attemptAt = attempt ? at(attempt.date) : null;
  const lastAt = at(lastWeek);
  const showLast = attemptAt === null || lastAt - attemptAt > 0.02;
  const showLastLabel = attemptAt === null || lastAt - attemptAt >= MIN_GAP;

  return (
    <div className="mt-4">
      <div className="relative mb-7">
        <div className="h-1.5 w-full rounded-full bg-line" />
        <div className="absolute left-0 top-0 h-1.5 rounded-full bg-muted" style={{ width: pct(at(today)) }} />
        {showLast ? (
          <Marker at={pct(lastAt)} label={showLastLabel ? lastWeekLabel : null} className="border-2 border-line bg-bg" text="text-label" />
        ) : null}
        {attempt && attemptAt !== null ? (
          <Marker at={pct(attemptAt)} label={attempt.label} className={MARKER_TONE[attempt.tone].mark} text={MARKER_TONE[attempt.tone].text} />
        ) : null}
      </div>
      <div className="flex justify-between text-[11px] text-label">
        <span>{formatShortDate(start)}</span>
        <span>{formatShortDate(end)}</span>
      </div>
    </div>
  );
}

function Marker({ at, label, className, text }: { at: string; label: string | null; className: string; text: string }) {
  return (
    <div className="absolute -top-[5px] flex -translate-x-1/2 flex-col items-center" style={{ left: at }}>
      <span aria-hidden className={`size-4 rotate-45 rounded-[3px] ${className}`} />
      {label ? <span className={`mt-1.5 whitespace-nowrap text-[11px] ${text}`}>{label}</span> : null}
    </div>
  );
}
