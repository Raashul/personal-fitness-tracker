import Link from "next/link";
import type { Goal, IsoDate } from "@/domain/types";
import { hasAttemptDay, type GoalMoment } from "@/lib/plan";
import { formatMarkValue, formatShortDate, goalCountdown } from "../format";
import { dayLabel, momentFix, QuickReply } from "../goal-moment";
import { Card, SectionLabel } from "../ui";

const TILE = "num flex size-11 shrink-0 flex-col items-center justify-center rounded-xl leading-none";

/** Planned moments first by date (missing ones last among them), then the projected ones by week. */
function order(m: GoalMoment): string {
  switch (m.kind) {
    case "attempt":
    case "short_test":
      return `0${m.date}`;
    case "missing":
      return "1";
    case "projected":
      return `2${m.weekStart}`;
  }
}

/** "Goal attempts" at the top of Week: when each goal's attempt day comes, or what's off with it. */
export function GoalStrip({ goals, moments, today }: { goals: Goal[]; moments: GoalMoment[]; today: IsoDate }) {
  const rows = moments
    .flatMap((moment) => {
      const goal = goals.find((g) => g.id === moment.goalId);
      return goal && hasAttemptDay(goal) ? [{ goal, moment }] : [];
    })
    .sort((a, b) => order(a.moment).localeCompare(order(b.moment)));
  if (rows.length === 0) return null;

  return (
    <Card as="section" tone="accent" className="!p-3.5">
      <div className="flex items-center justify-between">
        <SectionLabel className="!text-accent">Goal attempts</SectionLabel>
        <Link href="/goals" className="text-xs text-label underline-offset-4 hover:underline">
          Goals ›
        </Link>
      </div>
      <ul className="mt-2.5 flex flex-col gap-2">
        {rows.map(({ goal, moment }, i) => (
          <li
            key={goal.id}
            className={`flex items-center gap-3 ${i > 0 && moment.kind === "projected" && rows[i - 1].moment.kind !== "projected" ? "border-t border-accent-line/60 pt-2" : ""}`}
          >
            <StripRow goal={goal} moment={moment} today={today} />
          </li>
        ))}
      </ul>
    </Card>
  );
}

function StripRow({ goal, moment, today }: { goal: Goal; moment: GoalMoment; today: IsoDate }) {
  const title = (
    <p className="num font-semibold text-ink">
      {goal.label} {formatMarkValue(goal.target, goal.unit)}
    </p>
  );
  const quarter = `${goal.quarter.slice(5)} goal`;
  const fix = momentFix(goal, moment);

  switch (moment.kind) {
    case "attempt": {
      const { n, unit } = goalCountdown(today, moment.date);
      const tile = moment.alreadyMet ? "border border-accent-line text-accent" : "bg-accent text-on-accent";
      return (
        <>
          <Countdown className={tile} n={n === 0 ? "◆" : String(n)} unit={n === 0 ? "today" : unit} />
          <div className="min-w-0 flex-1">
            {title}
            <p className="text-xs text-muted">
              {dayLabel(moment.date)} · {moment.alreadyMet ? "already met, re-test" : quarter}
            </p>
          </div>
        </>
      );
    }
    case "projected": {
      const { n, unit } = goalCountdown(today, moment.weekStart);
      return (
        <>
          <Countdown className="border border-dashed border-accent-line text-accent" n={String(n)} unit={unit} />
          <div className="min-w-0 flex-1">
            {title}
            <p className="text-xs text-muted">
              Later: attempt projected wk of {formatShortDate(moment.weekStart)} · {n} {unit}
            </p>
          </div>
        </>
      );
    }
    case "short_test":
    case "missing":
      return (
        <>
          <span className={`${TILE} border border-warn-line text-lg font-bold text-warn`} aria-hidden>
            {moment.kind === "short_test" ? "!" : "?"}
          </span>
          <div className="min-w-0 flex-1">
            {title}
            <p className="text-xs text-warn">
              {moment.kind === "short_test"
                ? `${formatShortDate(moment.date)} test tops out at ${formatMarkValue(moment.planned, goal.unit)}`
                : `No attempt planned before ${goal.quarter.slice(5)} ends`}
            </p>
          </div>
          {fix ? <QuickReply {...fix} /> : null}
        </>
      );
  }
}

function Countdown({ n, unit, className }: { n: string; unit: string; className: string }) {
  return (
    <span className={`${TILE} ${className}`}>
      <span className="text-lg font-bold">{n}</span>
      <span className="text-[9px] font-semibold uppercase">{unit}</span>
    </span>
  );
}
