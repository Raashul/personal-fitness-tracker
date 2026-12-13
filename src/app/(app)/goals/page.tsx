import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { QuarterId as QuarterIdSchema, type Goal, type GoalAssessment, type IsoDate, type QuarterId } from "@/domain/types";
import {
  describeGoalChange,
  formatGoalValue,
  formatMarkValue,
  formatShortDate,
  goalCountdown,
  goalGroup,
  goalProgress,
  isoDateInZone,
  type GoalGroup,
} from "@/components/format";
import { dayLabel, momentFix, QuickReply } from "@/components/goal-moment";
import { VoiceOrigin } from "@/components/global-voice";
import { ChevronLeftIcon, ChevronRightIcon } from "@/components/icons";
import { QuarterTimeline, type TimelineMarker } from "@/components/quarter-timeline";
import { Card, Chip, ProgressBar, ScreenHeader, ScreenSkeleton, SectionLabel, type ChipTone, type Tone } from "@/components/ui";
import { listGoalChanges, listGoals, listLogs, listRecords, listTimeOff, listWeekPlans, listWeights } from "@/db/repo";
import { addDays, planWindow, PLAN_HORIZON_WEEKS, quarterEnd, quarterOf } from "@/lib/dates";
import { assessGoals, goalMoments, type GoalMoment } from "@/lib/plan";
import { firstParam, GOAL_LOOKBACK_DAYS, loadBase, type SearchParams } from "../_lib/load";

export const metadata: Metadata = { title: "Goals · Coach" };

export default function GoalsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense
      fallback={
        <>
          <ScreenHeader title="Goals" />
          <ScreenSkeleton rows={4} />
        </>
      }
    >
      <GoalsScreen searchParams={searchParams} />
    </Suspense>
  );
}

/** December is the ramp-in block for next year's Q1, so default to the quarter being planned. */
function defaultQuarter(today: string): QuarterId {
  return today.slice(5, 7) === "12" ? `${Number(today.slice(0, 4)) + 1}-Q1` : quarterOf(today);
}

const GROUPS: GoalGroup[] = ["Strength", "Running", "Body weight"];

async function GoalsScreen({ searchParams }: { searchParams: SearchParams }) {
  const [{ db, settings, today }, sp] = await Promise.all([loadBase(), searchParams]);
  const parsed = QuarterIdSchema.safeParse(firstParam(sp.q));
  const quarter = parsed.success ? parsed.data : defaultQuarter(today);
  const year = Number(quarter.slice(0, 4));
  const since = addDays(today, -GOAL_LOOKBACK_DAYS);
  const window = planWindow(today);

  const [allGoals, changes, records, logs, weights, timeOff, plans] = await Promise.all([
    listGoals(db, { quarter, includeInactive: true }),
    listGoalChanges(db, { quarter, limit: 30 }),
    listRecords(db),
    listLogs(db, since, today),
    listWeights(db, since, today),
    listTimeOff(db, since, quarterEnd(quarter)),
    listWeekPlans(db, window[0], window[PLAN_HORIZON_WEEKS - 1]),
  ]);
  const goals = allGoals.filter((g) => g.status !== "replaced" && g.status !== "dropped");
  const active = goals.filter((g) => g.status === "active");
  const assessments = assessGoals({
    goals: active,
    records,
    logs,
    weights,
    timeOff,
    guardrails: settings.guardrails,
    today,
  });
  const byGoal = new Map(assessments.map((a) => [a.goalId, a]));
  const momentByGoal = new Map(goalMoments({ goals: active, assessments, plans, today }).map((m) => [m.goalId, m]));

  return (
    <>
      <ScreenHeader title="Goals" />
      <VoiceOrigin label={`Goals · ${quarter.slice(5)} ${year}`} />
      <div className="flex flex-col gap-5 px-5 pb-6">
        <nav aria-label="Quarters" className="flex items-center gap-1">
          <QuarterNav href={`/goals?q=${year - 1}-Q4`} label={`Q4 ${year - 1}`}>
            <ChevronLeftIcon width={18} height={18} />
          </QuarterNav>
          <ul className="grid flex-1 grid-cols-4 gap-1 rounded-2xl border border-line bg-surface p-1">
            {[1, 2, 3, 4].map((n) => {
              const q = `${year}-Q${n}`;
              const active = q === quarter;
              return (
                <li key={q}>
                  <Link
                    href={`/goals?q=${q}`}
                    aria-current={active ? "page" : undefined}
                    aria-label={`Q${n} ${year}`}
                    className={`flex min-h-11 items-center justify-center rounded-xl text-sm font-semibold ${
                      active ? "bg-accent text-on-accent" : "text-muted hover:text-ink"
                    }`}
                  >
                    Q{n}
                  </Link>
                </li>
              );
            })}
          </ul>
          <QuarterNav href={`/goals?q=${year + 1}-Q1`} label={`Q1 ${year + 1}`}>
            <ChevronRightIcon width={18} height={18} />
          </QuarterNav>
        </nav>
        <p className="-mt-3 text-center text-xs text-label">{year}</p>

        {goals.length === 0 ? (
          <Card>
            <p className="text-sm text-muted">
              No goals for {quarter.slice(5)} {year} yet. Tell the coach in{" "}
              <Link href="/chat" className="font-medium text-accent underline-offset-4 hover:underline">
                Chat
              </Link>
              , like “Q1: bench 235, run a half under 1:45”.
            </p>
          </Card>
        ) : (
          GROUPS.map((group) => {
            const inGroup = goals.filter((g) => goalGroup(g.kind) === group);
            if (inGroup.length === 0) return null;
            return (
              <section key={group} className="flex flex-col gap-2.5">
                <SectionLabel>{group}</SectionLabel>
                <ul className="flex flex-col gap-2.5">
                  {inGroup.map((g) =>
                    g.result === null ? (
                      <GoalRow key={g.id} goal={g} assessment={byGoal.get(g.id)} moment={momentByGoal.get(g.id)} today={today} />
                    ) : (
                      <ClosedGoalRow key={g.id} goal={g} result={g.result} />
                    ),
                  )}
                </ul>
              </section>
            );
          })
        )}

        {changes.length > 0 ? (
          <section className="flex flex-col gap-2.5">
            <SectionLabel>Goal changes</SectionLabel>
            <ol className="flex flex-col divide-y divide-line rounded-2xl border border-line bg-surface px-4">
              {changes.map((c) => (
                <li key={c.id} className="grid grid-cols-[3.25rem_1fr] gap-3 py-3">
                  <span className="pt-px text-xs text-label">
                    {formatShortDate(isoDateInZone(c.at, settings.timezone))}
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm text-ink">{describeGoalChange(c)}</p>
                    {c.reason ? <p className="mt-0.5 text-sm text-muted">“{c.reason}”</p> : null}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        ) : null}

        <p className="text-center text-xs leading-relaxed text-label">
          Set or change goals by talking to the coach in{" "}
          <Link href="/chat" className="text-muted underline underline-offset-4">
            Chat
          </Link>
          .
        </p>
      </div>
    </>
  );
}

function QuarterNav({ href, label, children }: { href: string; label: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-label={label}
      className="flex size-11 shrink-0 items-center justify-center rounded-full text-label hover:text-ink"
    >
      {children}
    </Link>
  );
}

const STATUS: Record<GoalAssessment["status"], { label: string; tone: Tone | "muted" }> = {
  on_track: { label: "On track", tone: "accent" },
  at_risk: { label: "At risk", tone: "warn" },
  achieved: { label: "Achieved", tone: "accent" },
  no_data: { label: "No data", tone: "muted" },
};

/** The header tag of a goal with a moment: the attempt date, or what's wrong with its test. */
function momentChip(moment: GoalMoment | undefined, today: IsoDate): { label: string; tone: ChipTone } | null {
  switch (moment?.kind) {
    case "attempt": {
      const { n, unit } = goalCountdown(today, moment.date);
      return { label: `${dayLabel(moment.date)} · ${n === 0 ? "today" : `${n} ${unit}`}`, tone: moment.alreadyMet ? "accent" : "goal" };
    }
    case "short_test":
      return { label: "Short test", tone: "warn" };
    case "missing":
      return { label: "No attempt", tone: "warn" };
    default:
      return null;
  }
}

/** The solid ◆ on the quarter timeline: the planned day, the short test, or the projected week. */
function attemptMarker(goal: Goal, moment: GoalMoment | undefined): TimelineMarker | null {
  switch (moment?.kind) {
    case "attempt":
      return { date: moment.date, label: formatShortDate(moment.date), tone: "accent" };
    case "short_test":
      return { date: moment.date, label: `test ${formatMarkValue(moment.planned, goal.unit)}`, tone: "warn" };
    case "projected":
      return { date: moment.weekStart, label: `attempt ~${formatShortDate(moment.weekStart)}`, tone: "accent" };
    default:
      return null;
  }
}

/** One line under the goal on when it gets attempted. */
function momentLine(goal: Goal, moment: GoalMoment | undefined): string | null {
  const target = formatMarkValue(goal.target, goal.unit);
  switch (moment?.kind) {
    case "attempt":
      return moment.alreadyMet
        ? `Re-test planned ${dayLabel(moment.date)}: goal already met.`
        : `Attempt planned ${dayLabel(moment.date)}: work up to ${target}.`;
    case "short_test":
      return `The ${dayLabel(moment.date)} test tops out at ${formatMarkValue(moment.planned, goal.unit)}, short of ${target}.`;
    case "missing":
      return `No ${target} attempt planned before ${goal.quarter.slice(5)} ends.`;
    case "projected":
      return `Projected ready the week of ${formatShortDate(moment.weekStart)}; the coach plans the attempt then.`;
    default:
      return null;
  }
}

function GoalRow({
  goal,
  assessment,
  moment,
  today,
}: {
  goal: Goal;
  assessment: GoalAssessment | undefined;
  moment: GoalMoment | undefined;
  today: IsoDate;
}) {
  const status = goal.status === "achieved" ? "achieved" : (assessment?.status ?? "no_data");
  const { label, tone } = STATUS[status];
  const current = assessment?.current ?? null;
  const progress = status === "achieved" ? 1 : goalProgress(goal.baseline, goal.target, current);
  const atRisk = status === "at_risk";
  const fix = moment ? momentFix(goal, moment) : null;
  const warn = atRisk || fix !== null;
  const chip = momentChip(moment, today) ?? { label, tone };
  const glow = moment?.kind === "attempt" && !moment.alreadyMet;
  const line = momentLine(goal, moment);
  const replies = [
    ...(fix ? [[fix.label, fix.prefill]] : []),
    ...(atRisk
      ? [
          ["Extend it", `My ${goal.label} goal is at risk. Let's extend the deadline.`],
          ["Lower it", `My ${goal.label} goal is at risk. Let's lower the target.`],
          ["Steeper plan", `My ${goal.label} goal is at risk. Give me the steeper plan, within the guardrails.`],
        ]
      : []),
  ];

  return (
    <Card as="li" tone={warn ? "warn" : "default"} className={glow ? "goal-glow" : ""}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-muted">{goal.label}</p>
        <Chip tone={chip.tone}>{chip.label}</Chip>
      </div>
      <p className="num mt-1 text-3xl font-semibold tracking-tight">
        <span className={current === null ? "text-label" : "text-ink"}>
          {current === null ? "—" : formatGoalValue(current, goal.unit)}
        </span>
        <span className="px-2 text-xl text-label">→</span>
        <span className={atRisk ? "text-warn" : "text-accent"}>{formatGoalValue(goal.target, goal.unit)}</span>
      </p>
      <GoalBar goal={goal} value={progress} tone={atRisk ? "warn" : "accent"} />
      <QuarterTimeline
        quarter={goal.quarter}
        today={today}
        attempt={attemptMarker(goal, moment)}
        lastWeekLabel={moment?.kind === "missing" ? "no attempt" : "quarter test"}
      />
      {assessment?.explanation ? (
        <p className={`mt-2 text-sm ${atRisk ? "text-warn" : "text-muted"}`}>{assessment.explanation}</p>
      ) : null}
      {line ? <p className={`mt-1 text-sm ${fix ? "text-warn" : "text-muted"}`}>{line}</p> : null}
      {replies.length > 0 ? (
        <ul className="mt-3 flex flex-wrap gap-2" aria-label="Quick replies">
          {replies.map(([text, prefill]) => (
            <li key={text}>
              <QuickReply label={text} prefill={prefill} />
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}

function GoalBar({ goal, value, tone }: { goal: Goal; value: number; tone: Tone }) {
  if (goal.baseline === null) return null;
  return (
    <div className="mt-3">
      <ProgressBar value={value} tone={tone} label={`${goal.label} progress`} />
      <div className="mt-1 flex justify-between text-[11px] text-label">
        <span>{formatGoalValue(goal.baseline, goal.unit)}</span>
        <span>{formatGoalValue(goal.target, goal.unit)}</span>
      </div>
    </div>
  );
}

/** A goal whose quarter is over: what was reached against the target. */
function ClosedGoalRow({ goal, result }: { goal: Goal; result: number }) {
  const achieved = goal.status === "achieved";
  const target = formatGoalValue(goal.target, goal.unit);
  const gap = formatGoalValue(Math.abs(goal.target - result), goal.unit);
  return (
    <Card as="li">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-muted">{goal.label}</p>
        <Chip tone={achieved ? "accent" : "warn"}>{achieved ? "Achieved" : "Missed"}</Chip>
      </div>
      <p className="num mt-1 text-3xl font-semibold tracking-tight">
        <span className="text-ink">{formatGoalValue(result, goal.unit)}</span>
        <span className="px-2 text-xl text-label">→</span>
        <span className={achieved ? "text-accent" : "text-label"}>{target}</span>
      </p>
      <GoalBar goal={goal} value={achieved ? 1 : goalProgress(goal.baseline, goal.target, result)} tone={achieved ? "accent" : "warn"} />
      <p className="mt-2 text-sm text-muted">
        {achieved
          ? `Goal was ${target}. Done.`
          : `Goal was ${target}. Finished at ${formatGoalValue(result, goal.unit)}, ${gap} short.`}
      </p>
    </Card>
  );
}
