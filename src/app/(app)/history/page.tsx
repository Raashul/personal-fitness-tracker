import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import type { Goal, GoalKind, LiftKey, LoggedItem, PlannedItem, SessionLog } from "@/domain/types";
import { LineChart } from "@/components/charts/line-chart";
import {
  findShortfall,
  formatDay,
  formatGoalValue,
  formatLoggedItem,
  formatNumber,
  formatShortDate,
  weeklySeries,
} from "@/components/format";
import { VoiceOrigin } from "@/components/global-voice";
import { Card, Chip, ScreenHeader, ScreenSkeleton, SectionLabel } from "@/components/ui";
import { listGoals, listLogs, listWeekPlans, listWeights } from "@/db/repo";
import { addDays, trainingQuarterOf, weekStartOf } from "@/lib/dates";
import { best1RMFromSets } from "@/lib/plan";
import { firstParam, loadBase, type SearchParams } from "../_lib/load";

export const metadata: Metadata = { title: "History · Coach" };

const WEEKS = 12;

type MetricKey = LiftKey | "pullup" | "long_run" | "weekly_miles";

interface Metric {
  label: string;
  chartTitle: string;
  goalKind: GoalKind;
  combine: "max" | "sum";
  format: (v: number) => string;
  valueOf: (log: SessionLog) => number | null;
  matchesGoal?: (g: Goal) => boolean;
}

function liftMetric(lift: LiftKey, label: string): Metric {
  return {
    label,
    chartTitle: "Est. 1RM · weekly best",
    goalKind: "lift_1rm",
    combine: "max",
    format: (v) => `${formatNumber(v, 0)}`,
    valueOf: (log) => {
      const sets = strengthSets(log.items, lift);
      return sets.length ? best1RMFromSets(sets) : null;
    },
    matchesGoal: (g) => g.lift === lift,
  };
}

function strengthSets(items: LoggedItem[], movement: string) {
  return items.flatMap((i) => (i.type === "strength" && i.movement === movement ? i.sets : []));
}

function runDistances(items: LoggedItem[]): number[] {
  return items.flatMap((i) => (i.type === "run" ? [i.distanceMi] : []));
}

const METRICS: Record<MetricKey, Metric> = {
  bench: liftMetric("bench", "Bench"),
  squat: liftMetric("squat", "Squat"),
  deadlift: liftMetric("deadlift", "Deadlift"),
  ohp: liftMetric("ohp", "OHP"),
  pullup: {
    label: "Pull-ups",
    chartTitle: "Max reps · weekly best",
    goalKind: "pullup_reps",
    combine: "max",
    format: (v) => formatNumber(v, 0),
    valueOf: (log) => {
      const sets = strengthSets(log.items, "pullup");
      return sets.length ? Math.max(...sets.map((s) => s.reps)) : null;
    },
  },
  long_run: {
    label: "Long run",
    chartTitle: "Longest run · mi",
    goalKind: "run_distance",
    combine: "max",
    format: (v) => formatNumber(v, 1),
    valueOf: (log) => {
      const d = runDistances(log.items);
      return d.length ? Math.max(...d) : null;
    },
  },
  weekly_miles: {
    label: "Weekly miles",
    chartTitle: "Miles per week",
    goalKind: "weekly_mileage",
    combine: "sum",
    format: (v) => formatNumber(v, 1),
    valueOf: (log) => {
      const d = runDistances(log.items);
      return d.length ? d.reduce((a, b) => a + b, 0) : null;
    },
  },
};

const METRIC_KEYS = Object.keys(METRICS) as MetricKey[];

function isMetricKey(v: string | undefined): v is MetricKey {
  return v !== undefined && (METRIC_KEYS as string[]).includes(v);
}

/** The active goal for this metric: the current training quarter's, else the nearest upcoming one. */
function pickGoal(goals: Goal[], kind: GoalKind, currentQuarter: string, match?: (g: Goal) => boolean): Goal | null {
  const candidates = goals
    .filter((g) => g.kind === kind && (!match || match(g)) && g.quarter >= currentQuarter)
    .sort((a, b) => a.quarter.localeCompare(b.quarter));
  return candidates[0] ?? null;
}

export default function HistoryPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense
      fallback={
        <>
          <ScreenHeader title="History" />
          <ScreenSkeleton rows={4} />
        </>
      }
    >
      <HistoryScreen searchParams={searchParams} />
    </Suspense>
  );
}

async function HistoryScreen({ searchParams }: { searchParams: SearchParams }) {
  const [{ db, today }, sp] = await Promise.all([loadBase(), searchParams]);
  const m = firstParam(sp.m);
  const key: MetricKey = isMetricKey(m) ? m : "bench";
  const metric = METRICS[key];

  const currentWeek = weekStartOf(today);
  const weekStarts = Array.from({ length: WEEKS }, (_, i) => addDays(currentWeek, (i - WEEKS + 1) * 7));
  const from = weekStarts[0];

  const [logs, weights, goals, plans] = await Promise.all([
    listLogs(db, from, today),
    listWeights(db, from, today),
    listGoals(db),
    listWeekPlans(db, from, currentWeek),
  ]);

  const currentQuarter = trainingQuarterOf(currentWeek);
  const goal = pickGoal(goals, metric.goalKind, currentQuarter, metric.matchesGoal);
  const weightGoal = pickGoal(goals, "bodyweight", currentQuarter);

  const series = weeklySeries(logs, weekStarts, metric.valueOf, metric.combine);
  const points = series.map((p) => ({ label: formatShortDate(p.weekStart), value: p.value }));
  const withData = series.filter((p) => p.value !== null);
  const latest = withData[withData.length - 1]?.value ?? null;
  const first = withData[0]?.value ?? null;

  const sortedWeights = [...weights].sort((a, b) => a.date.localeCompare(b.date));
  const weightPoints = sortedWeights.map((w) => ({ label: formatShortDate(w.date), value: w.weightLb }));
  const latestWeight = sortedWeights[sortedWeights.length - 1] ?? null;

  const plannedById = new Map<string, PlannedItem[]>();
  for (const p of plans) for (const s of p.sessions) plannedById.set(s.id, s.items);
  const recent = [...logs]
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
    .slice(0, 12);

  return (
    <>
      <ScreenHeader title="History" />
      <VoiceOrigin label={`History · ${metric.label}`} />
      <div className="flex flex-col gap-5 pb-6">
        <nav aria-label="Movement" className="-mb-1 overflow-x-auto px-5 [scrollbar-width:none]">
          <ul className="flex w-max gap-2">
            {METRIC_KEYS.map((k) => (
              <li key={k}>
                <Link
                  href={k === "bench" ? "/history" : `/history?m=${k}`}
                  aria-current={k === key ? "page" : undefined}
                  className={`inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-medium ${
                    k === key ? "border-accent bg-accent text-on-accent" : "border-line text-muted hover:text-ink"
                  }`}
                >
                  {METRICS[k].label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex flex-col gap-5 px-5">
          <Card as="section">
            <SectionLabel>{metric.chartTitle}</SectionLabel>
            <div className="mt-2 flex items-baseline justify-between gap-3">
              <p className="num text-4xl font-semibold tracking-tight">
                {latest === null ? "—" : metric.format(latest)}
                {latest !== null && first !== null && withData.length > 1 && latest !== first ? (
                  <span className={`ml-2 text-base font-medium ${latest > first ? "text-accent" : "text-warn"}`}>
                    {latest > first ? "+" : "−"}
                    {metric.format(Math.abs(latest - first))}
                  </span>
                ) : null}
              </p>
              {goal ? (
                <p className="text-right text-sm text-muted">
                  Goal <span className="num font-semibold text-accent">{formatGoalValue(goal.target, goal.unit)}</span>
                  <span className="block text-[11px] text-label">{goal.quarter.replace("-", " ")}</span>
                </p>
              ) : null}
            </div>
            <div className="mt-3">
              <LineChart
                points={points}
                goal={goal?.target ?? null}
                format={metric.format}
                ariaLabel={`${metric.label}, ${metric.chartTitle}, last ${WEEKS} weeks`}
              />
            </div>
          </Card>

          <Card as="section">
            <SectionLabel>Body weight</SectionLabel>
            <div className="mt-2 flex items-baseline justify-between gap-3">
              <p className="num text-4xl font-semibold tracking-tight">
                {latestWeight ? formatNumber(latestWeight.weightLb, 1) : "—"}
                <span className="ml-1 text-base font-normal text-muted">lb</span>
              </p>
              {weightGoal ? (
                <p className="text-right text-sm text-muted">
                  Goal{" "}
                  <span className="num font-semibold text-accent">
                    {formatGoalValue(weightGoal.target, weightGoal.unit)}
                  </span>
                </p>
              ) : null}
            </div>
            <div className="mt-3">
              <LineChart
                points={weightPoints}
                goal={weightGoal?.target ?? null}
                format={(v) => formatNumber(v, 1)}
                ariaLabel={`Body weight in pounds, last ${WEEKS} weeks`}
              />
            </div>
          </Card>

          <section className="flex flex-col gap-2.5">
            <SectionLabel>Recent sessions</SectionLabel>
            {recent.length === 0 ? (
              <Card>
                <p className="text-sm text-muted">Nothing logged yet. Tell the coach how your workout went.</p>
              </Card>
            ) : (
              <ul className="flex flex-col divide-y divide-line rounded-2xl border border-line bg-surface px-4">
                {recent.map((log) => (
                  <RecentSession
                    key={log.id}
                    log={log}
                    planned={log.plannedSessionId ? (plannedById.get(log.plannedSessionId) ?? null) : null}
                  />
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </>
  );
}

function RecentSession({ log, planned }: { log: SessionLog; planned: PlannedItem[] | null }) {
  const short = log.items.some((i) => findShortfall(planned, i) !== null);
  const skipped = log.items.some((i) => i.type === "accessory" && !i.done);
  const main = log.items.filter((i) => i.type === "run" || (i.type === "strength" && i.movement !== null));
  const shown = (main.length ? main : log.items).slice(0, 3);
  return (
    <li className="flex flex-col gap-1.5 py-3">
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-display font-semibold">{log.title}</p>
        <div className="flex shrink-0 items-center gap-2">
          {short ? <Chip tone="warn">Short</Chip> : skipped ? <Chip tone="muted">Partial</Chip> : null}
          <span className="text-xs text-label">{formatDay(log.date)}</span>
        </div>
      </div>
      <ul className="flex flex-col gap-0.5">
        {shown.map((item, i) => {
          const { label, detail } = formatLoggedItem(item);
          const itemShort = findShortfall(planned, item) !== null;
          return (
            <li key={i} className="flex justify-between gap-3 text-sm">
              <span className="truncate text-muted">{label}</span>
              <span className={`num shrink-0 ${itemShort ? "text-warn" : "text-ink"}`}>{detail}</span>
            </li>
          );
        })}
      </ul>
      {log.notes ? <p className="text-sm text-label">“{log.notes}”</p> : null}
    </li>
  );
}
