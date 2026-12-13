import Link from "next/link";
import type { Goal, IsoDate } from "@/domain/types";
import type { GoalMark, GoalMoment } from "@/lib/plan";
import { formatMarkValue, formatShortDate, formatWeekday } from "./format";
import { Chip, type ChipTone } from "./ui";

/** The tag of a goal on a day: ◆ for an attempt (✓ once done), ! for a test that stops short. */
export function GoalMarkChip({ mark }: { mark: GoalMark }) {
  const value = formatMarkValue(mark.planned, mark.goal.unit);
  const [symbol, tone]: [string, ChipTone] =
    mark.state === "short" ? ["!", "warn"] : mark.done ? ["✓", "goal"] : ["◆", mark.alreadyMet ? "accent" : "goal"];
  return (
    <Chip tone={tone} className="num">
      <span aria-hidden>{symbol}</span>
      {value}
      <span className="sr-only">
        {mark.state === "short" ? ` ${mark.goal.label} test below the goal` : ` ${mark.goal.label} goal attempt${mark.done ? ", done" : ""}`}
      </span>
    </Chip>
  );
}

/** An attempt that gets the lime rail and tint: a new goal, or one just hit on that day. */
export const isHighlight = (m: GoalMark) => m.state === "attempt" && (!m.alreadyMet || m.done);

/** "Mon Dec 28" */
export const dayLabel = (date: IsoDate) => `${formatWeekday(date)} ${formatShortDate(date)}`;

/** The chat request behind the orange states' button, or null when nothing needs fixing. */
export function momentFix(goal: Goal, moment: GoalMoment): { label: string; prefill: string } | null {
  const target = formatMarkValue(goal.target, goal.unit);
  if (moment.kind === "short_test") {
    const planned = formatMarkValue(moment.planned, goal.unit);
    return {
      label: "Fix",
      prefill: `My ${goal.label} test on ${dayLabel(moment.date)} tops out at ${planned}, below my ${target} goal. Make it work up to ${target}.`,
    };
  }
  if (moment.kind === "missing") {
    return {
      label: "Plan it",
      prefill: `No ${goal.label} attempt at ${target} is planned before ${goal.quarter.slice(5)} ends. Plan the attempt.`,
    };
  }
  return null;
}

export function QuickReply({ label, prefill }: { label: string; prefill: string }) {
  return (
    <Link
      href={`/chat?prefill=${encodeURIComponent(prefill)}`}
      className="inline-flex min-h-11 shrink-0 items-center rounded-full border border-warn-line px-4 text-sm font-medium text-warn hover:bg-warn-surface"
    >
      {label}
    </Link>
  );
}
