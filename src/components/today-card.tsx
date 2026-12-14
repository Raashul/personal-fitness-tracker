import Link from "next/link";
import type { IsoDate, PlannedSession, TimeOff } from "@/domain/types";
import type { GoalMark } from "@/lib/plan";
import { dayStatus, goalTag, restTitle } from "./format";
import { GoalMarkChip } from "./goal-moment";
import { StarIcon } from "./icons";
import { PlannedItems } from "./session-items";
import { Card, SectionLabel, StatusBadge } from "./ui";

/** A goal attempt on today's or tomorrow's session; a test that stops short is not one. */
const attemptOf = (marks: GoalMark[]) => marks.find((m) => m.state === "attempt") ?? null;

/** Compact "Today's plan" card at the top of the chat. On a goal attempt day it glows. */
export function TodayCard({
  session,
  today,
  hasPlan,
  goals,
  tomorrow,
  timeOff,
}: {
  session: PlannedSession | null;
  today: IsoDate;
  hasPlan: boolean;
  /** Goal marks on today's session. */
  goals: GoalMark[];
  /** Tomorrow's session and its goal marks, for a heads-up the day before an attempt. */
  tomorrow: { session: PlannedSession; goals: GoalMark[] } | null;
  /** Time off covering today: it names a rest day ("Travel") instead of "Rest". */
  timeOff: TimeOff | null;
}) {
  const ahead = tomorrow ? attemptOf(tomorrow.goals) : null;
  const headsUp =
    tomorrow && ahead ? (
      <div className="mt-3 flex items-center gap-3 rounded-xl border border-accent-line bg-accent-surface p-3">
        <span aria-hidden className="num text-2xl font-bold text-accent">
          ◆
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ink">
            Tomorrow: {goalTag(ahead.goal, ahead.planned)}
          </p>
          <p className="text-xs text-muted">{tomorrow.session.title}. Sleep and eat well tonight.</p>
        </div>
      </div>
    ) : null;

  if (!hasPlan) {
    return (
      <Card>
        <SectionLabel>Today’s plan</SectionLabel>
        <p className="mt-2 text-sm text-muted">No plan yet. Tell the coach your goals below.</p>
      </Card>
    );
  }
  if (!session || session.kind === "rest") {
    return (
      <Card>
        <div className="flex items-center justify-between">
          <SectionLabel>Today’s plan</SectionLabel>
          <Link href="/week" className="text-xs text-label underline-offset-4 hover:underline">
            Week
          </Link>
        </div>
        <p className="mt-2 font-display text-xl font-semibold">{restTitle(session ?? { title: "Rest" }, timeOff)}</p>
        {timeOff?.note ? <p className="mt-1 text-sm text-muted">{timeOff.note}</p> : null}
        {session?.note ? <p className="mt-1 text-sm text-muted">{session.note}</p> : null}
        {headsUp}
      </Card>
    );
  }
  const status = dayStatus({
    status: session.status,
    kind: session.kind,
    date: session.date,
    today,
    hasShortfall: false,
  });
  const attempt = attemptOf(goals);
  return (
    <Card tone={status === "done" || attempt ? "accent" : "default"} className={attempt ? "goal-glow" : ""}>
      <div className="flex items-center justify-between gap-2">
        <SectionLabel className={attempt ? "!text-accent" : ""}>{attempt ? "Goal day" : "Today’s plan"}</SectionLabel>
        <span className="flex items-center gap-1.5">
          {attempt ? <GoalMarkChip mark={attempt} /> : null}
          {!attempt || status === "done" ? <StatusBadge status={status} /> : null}
        </span>
      </div>
      <p className="mt-2 flex items-center gap-1.5 font-display text-xl font-semibold">
        {session.title}
        {session.critical ? (
          <StarIcon width={16} height={16} className="text-accent" aria-label="Key session" role="img" aria-hidden={false} />
        ) : null}
      </p>
      <div className="mt-3">
        <PlannedItems items={session.items} dense />
      </div>
      {session.note ? <p className="mt-3 text-sm text-muted">{session.note}</p> : null}
      {headsUp}
    </Card>
  );
}
