import type { PlannedSession, SessionKind, TimeOff } from "@/domain/types";
import type { GoalMark } from "@/lib/plan";
import { formatShortDate, formatWeekday, restTitle, sessionHeadline, type DayStatus } from "../format";
import { GoalMarkChip, isHighlight } from "../goal-moment";
import { StarIcon } from "../icons";
import { PlannedItems } from "../session-items";
import { StatusBadge } from "../ui";

export interface DayRowData {
  session: PlannedSession;
  status: DayStatus;
  /** Orange lines like "Bench 205 × 5, 5, 4 (planned 205 × 5 × 3)". */
  shortfallNotes: string[];
  isToday: boolean;
  /** Goals this day attempts or tests. */
  goals: GoalMark[];
  /** The time off a rest day falls in: it names the day ("Travel") instead of "Rest". */
  timeOff: TimeOff | null;
}

const KIND_DOT: Record<SessionKind, string> = {
  strength: "bg-accent",
  run: "bg-ink",
  other: "bg-muted",
  rest: "bg-line",
};

const ROW = "grid grid-cols-[3rem_minmax(0,1fr)_auto] items-center gap-2 py-2.5";

/** One day of a week card. Days with targets or notes expand to them; today starts open. */
export function DayRow({ session, status, shortfallNotes, isToday, goals, timeOff }: DayRowData) {
  const rest = session.kind === "rest";
  const offNote = timeOff?.note ?? null;
  const hasBody =
    (!rest && session.items.length > 0) || shortfallNotes.length > 0 || session.note !== null || offNote !== null;
  const headline = rest || goals.length > 0 ? null : sessionHeadline(session.items);
  const highlight = goals.some(isHighlight);
  const summary = (
    <>
      <span className="flex flex-col leading-tight">
        <span className={`text-[11px] font-semibold uppercase tracking-wider ${isToday || highlight ? "text-accent" : "text-label"}`}>
          {formatWeekday(session.date)}
        </span>
        <span className="num text-base font-semibold">{Number(session.date.slice(8))}</span>
        <span className="sr-only">{formatShortDate(session.date)}</span>
      </span>
      <span className={`flex min-w-0 items-center gap-2 font-display text-[15px] font-semibold ${rest ? "text-muted" : ""}`}>
        <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${KIND_DOT[session.kind]}`} />
        <span className="truncate">{rest ? restTitle(session, timeOff) : session.title}</span>
        {session.critical ? (
          <span title="Key session for a goal" className="shrink-0 text-accent">
            <StarIcon width={13} height={13} />
            <span className="sr-only">(key session)</span>
          </span>
        ) : null}
      </span>
      <span className="flex min-w-0 items-center gap-2">
        {headline ? <span className="num max-w-36 truncate text-sm text-muted">{headline}</span> : null}
        {goals.map((m) => (
          <GoalMarkChip key={m.goal.id} mark={m} />
        ))}
        {status !== "rest" && status !== "planned" ? <StatusBadge status={status} /> : null}
      </span>
    </>
  );

  return (
    <li
      aria-current={isToday ? "date" : undefined}
      className={`border-t first:border-t-0 ${highlight ? "goal-rail -mx-2 rounded-xl border-transparent bg-accent-surface px-2" : "border-line"}`}
    >
      {hasBody ? (
        <details open={isToday}>
          <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
            <div className={ROW}>{summary}</div>
          </summary>
          <div className="flex flex-col gap-2 pb-3 pl-[3.5rem]">
            {!rest ? <PlannedItems items={session.items} /> : null}
            {shortfallNotes.map((n) => (
              <p key={n} className="text-sm text-warn">
                {n}
              </p>
            ))}
            {offNote ? <p className="text-sm text-muted">{offNote}</p> : null}
            {session.note ? <p className="text-sm text-muted">{session.note}</p> : null}
          </div>
        </details>
      ) : (
        <div className={ROW}>{summary}</div>
      )}
    </li>
  );
}
