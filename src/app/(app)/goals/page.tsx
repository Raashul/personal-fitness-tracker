import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { QuarterId as QuarterIdSchema, type Goal, type GoalAssessment, type QuarterId } from "@/domain/types";
import {
  describeGoalChange,
  formatGoalValue,
  formatShortDate,
  goalGroup,
  goalProgress,
  isoDateInZone,
  type GoalGroup,
} from "@/components/format";
import { VoiceOrigin } from "@/components/global-voice";
import { ChevronLeftIcon, ChevronRightIcon } from "@/components/icons";
import { Card, Chip, ProgressBar, ScreenHeader, ScreenSkeleton, SectionLabel, type Tone } from "@/components/ui";
import { listGoalChanges, listGoals, listLogs, listRecords, listTimeOff, listWeights } from "@/db/repo";
import { addDays, quarterEnd, quarterOf } from "@/lib/dates";
import { assessGoals } from "@/lib/plan";
import { firstParam, loadBase, type SearchParams } from "../_lib/load";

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
  const since = addDays(today, -7 * 16);

  const [allGoals, changes, records, logs, weights, timeOff] = await Promise.all([
    listGoals(db, { quarter, includeInactive: true }),
    listGoalChanges(db, { quarter, limit: 30 }),
    listRecords(db),
    listLogs(db, since, today),
    listWeights(db, since, today),
    listTimeOff(db, since, quarterEnd(quarter)),
  ]);
  const goals = allGoals.filter((g) => g.status !== "replaced" && g.status !== "dropped");
  const assessments = assessGoals({
    goals: goals.filter((g) => g.status === "active"),
    records,
    logs,
    weights,
    timeOff,
    guardrails: settings.guardrails,
    today,
  });
  const byGoal = new Map(assessments.map((a) => [a.goalId, a]));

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
                      <GoalRow key={g.id} goal={g} assessment={byGoal.get(g.id)} />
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

function GoalRow({ goal, assessment }: { goal: Goal; assessment: GoalAssessment | undefined }) {
  const status = goal.status === "achieved" ? "achieved" : (assessment?.status ?? "no_data");
  const { label, tone } = STATUS[status];
  const current = assessment?.current ?? null;
  const progress = status === "achieved" ? 1 : goalProgress(goal.baseline, goal.target, current);
  const atRisk = status === "at_risk";
  const replies = atRisk
    ? [
        ["Extend it", `My ${goal.label} goal is at risk. Let's extend the deadline.`],
        ["Lower it", `My ${goal.label} goal is at risk. Let's lower the target.`],
        ["Steeper plan", `My ${goal.label} goal is at risk. Give me the steeper plan, within the guardrails.`],
      ]
    : [];

  return (
    <Card as="li" tone={atRisk ? "warn" : "default"}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-muted">{goal.label}</p>
        <Chip tone={tone}>{label}</Chip>
      </div>
      <p className="num mt-1 text-3xl font-semibold tracking-tight">
        <span className={current === null ? "text-label" : "text-ink"}>
          {current === null ? "—" : formatGoalValue(current, goal.unit)}
        </span>
        <span className="px-2 text-xl text-label">→</span>
        <span className={atRisk ? "text-warn" : "text-accent"}>{formatGoalValue(goal.target, goal.unit)}</span>
      </p>
      <GoalBar goal={goal} value={progress} tone={atRisk ? "warn" : "accent"} />
      {assessment?.explanation ? (
        <p className={`mt-2 text-sm ${atRisk ? "text-warn" : "text-muted"}`}>{assessment.explanation}</p>
      ) : null}
      {replies.length > 0 ? (
        <ul className="mt-3 flex flex-wrap gap-2" aria-label="Quick replies">
          {replies.map(([text, prefill]) => (
            <li key={text}>
              <Link
                href={`/chat?prefill=${encodeURIComponent(prefill)}`}
                className="inline-flex min-h-11 items-center rounded-full border border-warn-line px-4 text-sm font-medium text-warn hover:bg-warn-surface"
              >
                {text}
              </Link>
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
