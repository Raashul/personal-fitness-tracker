import type { PlannedSession } from "@/domain/types";
import { formatShortDate, formatWeekday, type DayStatus } from "../format";
import { StarIcon } from "../icons";
import { PlannedItems } from "../session-items";
import { StatusBadge } from "../ui";

export function DayCard({
  session,
  status,
  shortfallNotes,
  isToday,
}: {
  session: PlannedSession;
  status: DayStatus;
  /** Orange lines like "Bench 205 × 5, 5, 4 (planned 205 × 5 × 3)". */
  shortfallNotes: string[];
  isToday: boolean;
}) {
  const border = isToday
    ? "border-accent-line bg-accent-surface"
    : status === "missed" || status === "short"
      ? "border-warn-line bg-surface"
      : "border-line bg-surface";
  const rest = session.kind === "rest";
  return (
    <li
      aria-current={isToday ? "date" : undefined}
      className={`grid grid-cols-[3rem_1fr] gap-3 rounded-2xl border p-4 ${border} ${rest ? "py-3" : ""}`}
    >
      <div className="flex flex-col items-start">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-label">{formatWeekday(session.date)}</span>
        <span className="num text-2xl font-semibold leading-tight">{Number(session.date.slice(8))}</span>
        <span className="sr-only">{formatShortDate(session.date)}</span>
      </div>
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex items-start justify-between gap-2">
          <p className={`flex items-center gap-1.5 font-display text-base font-semibold ${rest ? "text-muted" : ""}`}>
            {session.title}
            {session.critical ? (
              <span title="Key session for a goal" className="text-accent">
                <StarIcon width={14} height={14} />
                <span className="sr-only">(key session)</span>
              </span>
            ) : null}
          </p>
          {status !== "rest" ? <StatusBadge status={status} /> : null}
        </div>
        {!rest ? <PlannedItems items={session.items} /> : null}
        {shortfallNotes.map((n) => (
          <p key={n} className="text-sm text-warn">
            {n}
          </p>
        ))}
        {session.note ? <p className="text-sm text-muted">{session.note}</p> : null}
      </div>
    </li>
  );
}
