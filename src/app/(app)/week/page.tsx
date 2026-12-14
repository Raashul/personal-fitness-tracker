import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import {
  IsoDate as IsoDateSchema,
  type Goal,
  type GoalAssessment,
  type IsoDate,
  type SessionLog,
  type TimeOff,
  type WeekPlan,
} from "@/domain/types";
import {
  dayStatus,
  formatWeekRange,
  planSourceLabel,
  quarterChip,
  shortfallNote,
  timeOffOn,
} from "@/components/format";
import { VoiceOrigin } from "@/components/global-voice";
import { ChevronLeftIcon, ChevronRightIcon } from "@/components/icons";
import { Card, ScreenHeader, ScreenSkeleton } from "@/components/ui";
import { GoalStrip } from "@/components/week/goal-strip";
import { WeekCard, type WeekView } from "@/components/week/week-card";
import { listLogs, listTimeOff, listWeekPlans } from "@/db/repo";
import { addDays, weekStartOf } from "@/lib/dates";
import { isHeavyWeek, loadVsUsual, reviewWeek, sessionGoalMarks, weekLoad, type WeekLoad } from "@/lib/plan";
import { firstParam, loadBase, loadGoalMoments, type SearchParams } from "../_lib/load";

export const metadata: Metadata = { title: "Week · Coach" };

export default function WeekPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense
      fallback={
        <>
          <ScreenHeader eyebrow=" " title="Week" />
          <ScreenSkeleton rows={5} />
        </>
      }
    >
      <WeekScreen searchParams={searchParams} />
    </Suspense>
  );
}

const WEEKS_SHOWN = 3;
/** Weeks before the current one whose plans set the usual load. */
const BASELINE_WEEKS = 4;

async function WeekScreen({ searchParams }: { searchParams: SearchParams }) {
  const [{ db, settings, today }, sp] = await Promise.all([loadBase(), searchParams]);
  const requested = IsoDateSchema.safeParse(firstParam(sp.week));
  const firstWeek = weekStartOf(requested.success ? requested.data : today);
  const lastWeek = addDays(firstWeek, 7 * (WEEKS_SHOWN - 1));
  const currentWeek = weekStartOf(today);

  const [plans, baselinePlans, logs, timeOff, goalState] = await Promise.all([
    listWeekPlans(db, firstWeek, lastWeek),
    listWeekPlans(db, addDays(currentWeek, -7 * BASELINE_WEEKS), currentWeek),
    listLogs(db, firstWeek, addDays(lastWeek, 6)),
    listTimeOff(db, firstWeek, addDays(lastWeek, 6)),
    loadGoalMoments(db, settings, today),
  ]);
  const usual = baselinePlans.filter((p) => !p.isDeload).map((p) => weekLoad(p.sessions));
  const weeks = Array.from({ length: WEEKS_SHOWN }, (_, i) => {
    const weekStart = addDays(firstWeek, 7 * i);
    return weekView({
      weekStart,
      plan: plans.find((p) => p.weekStart === weekStart) ?? null,
      logs,
      timeOff,
      usual,
      today,
      timezone: settings.timezone,
      goals: goalState.goals,
      assessments: goalState.assessments,
    });
  });

  const nav = (
    <nav aria-label="Weeks" className="flex items-center gap-1">
      <WeekLink week={addDays(firstWeek, -7)} label="Previous week" current={currentWeek}>
        <ChevronLeftIcon width={20} height={20} />
      </WeekLink>
      <WeekLink week={addDays(firstWeek, 7)} label="Next week" current={currentWeek}>
        <ChevronRightIcon width={20} height={20} />
      </WeekLink>
    </nav>
  );

  return (
    <>
      <VoiceOrigin label={`Week · ${formatWeekRange(firstWeek, addDays(lastWeek, 6))}`} />
      <ScreenHeader
        eyebrow={
          <>
            {formatWeekRange(firstWeek, addDays(lastWeek, 6))} · {quarterChip(firstWeek)}
            {firstWeek !== currentWeek ? (
              <>
                {" · "}
                <Link href="/week" className="text-accent underline-offset-4 hover:underline">
                  Back to this week
                </Link>
              </>
            ) : null}
          </>
        }
        title="Week"
        right={nav}
      />
      <div className="flex flex-col gap-3 px-5 pb-6">
        <GoalStrip goals={goalState.goals} moments={goalState.moments} today={today} />
        {plans.length === 0 ? (
          <Card>
            <p className="text-sm text-muted">
              No plan yet. Tell the coach your goals in{" "}
              <Link href="/chat" className="font-medium text-accent underline-offset-4 hover:underline">
                Chat
              </Link>
              .
            </p>
          </Card>
        ) : (
          weeks.map((w) => <WeekCard key={w.weekStart} week={w} />)
        )}
      </div>
    </>
  );
}

function weekView(input: {
  weekStart: IsoDate;
  plan: WeekPlan | null;
  logs: SessionLog[];
  timeOff: TimeOff[];
  usual: WeekLoad[];
  today: IsoDate;
  timezone: string;
  goals: Goal[];
  assessments: GoalAssessment[];
}): WeekView {
  const { weekStart, plan, today } = input;
  const weekEnd = addDays(weekStart, 6);
  const currentWeek = weekStartOf(today);
  const range = formatWeekRange(weekStart, weekEnd);
  const label = weekStart === currentWeek ? "This week" : weekStart === addDays(currentWeek, 7) ? "Next week" : range;
  const view = { weekStart, label, range, projected: weekStart > currentWeek };
  if (!plan) return { ...view, planned: null };

  const logs = input.logs.filter((l) => l.date >= weekStart && l.date <= weekEnd);
  const review = reviewWeek({ plan, logs, today, previousReview: null });
  const reviewById = new Map(review.sessions.map((s) => [s.plannedSessionId, s]));
  const load = weekLoad(plan.sessions);
  const vsUsual = loadVsUsual(load, input.usual);
  return {
    ...view,
    planned: {
      sourceLabel: planSourceLabel(plan.source, plan.createdAt, input.timezone),
      summary: plan.summary,
      isDeload: plan.isDeload,
      load,
      vsUsual,
      heavy: isHeavyWeek(vsUsual),
      days: plan.sessions.map((s) => {
        const r = reviewById.get(s.id);
        const shortfallNotes = (r?.failedMovements ?? []).map((f) => shortfallNote(f.movement, f.planned, f.actual));
        return {
          session: s,
          isToday: s.date === today,
          shortfallNotes,
          goals: sessionGoalMarks(s, input.goals, input.assessments),
          timeOff: s.kind === "rest" ? timeOffOn(s.date, input.timeOff) : null,
          status: dayStatus({
            status: r?.status ?? s.status,
            kind: s.kind,
            date: s.date,
            today,
            hasShortfall: shortfallNotes.length > 0,
          }),
        };
      }),
    },
  };
}

function WeekLink({
  week,
  current,
  label,
  children,
}: {
  week: string;
  current: string;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={week === current ? "/week" : `/week?week=${week}`}
      aria-label={label}
      className="flex size-11 items-center justify-center rounded-full border border-line text-muted hover:text-ink"
    >
      {children}
    </Link>
  );
}
