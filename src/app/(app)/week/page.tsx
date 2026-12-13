import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { IsoDate as IsoDateSchema } from "@/domain/types";
import {
  dayStatus,
  formatWeekRange,
  planSourceLabel,
  quarterChip,
  shortfallNote,
} from "@/components/format";
import { VoiceOrigin } from "@/components/global-voice";
import { ChevronLeftIcon, ChevronRightIcon } from "@/components/icons";
import { Card, Chip, ScreenHeader, ScreenSkeleton } from "@/components/ui";
import { DayCard } from "@/components/week/day-card";
import { getWeekPlan, listLogs } from "@/db/repo";
import { addDays, weekStartOf } from "@/lib/dates";
import { reviewWeek } from "@/lib/plan";
import { firstParam, loadBase, type SearchParams } from "../_lib/load";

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

async function WeekScreen({ searchParams }: { searchParams: SearchParams }) {
  const [{ db, settings, today }, sp] = await Promise.all([loadBase(), searchParams]);
  const requested = IsoDateSchema.safeParse(firstParam(sp.week));
  const weekStart = weekStartOf(requested.success ? requested.data : today);
  const weekEnd = addDays(weekStart, 6);
  const currentWeek = weekStartOf(today);

  const [plan, logs] = await Promise.all([getWeekPlan(db, weekStart), listLogs(db, weekStart, weekEnd)]);
  const review = plan ? reviewWeek({ plan, logs, today, previousReview: null }) : null;
  const reviewById = new Map(review?.sessions.map((s) => [s.plannedSessionId, s]));

  const nav = (
    <nav aria-label="Weeks" className="flex items-center gap-1">
      <WeekLink week={addDays(weekStart, -7)} label="Previous week" current={currentWeek}>
        <ChevronLeftIcon width={20} height={20} />
      </WeekLink>
      <WeekLink week={addDays(weekStart, 7)} label="Next week" current={currentWeek}>
        <ChevronRightIcon width={20} height={20} />
      </WeekLink>
    </nav>
  );

  return (
    <>
      <VoiceOrigin label={`Week · ${formatWeekRange(weekStart, weekEnd)}`} />
      <ScreenHeader
        eyebrow={
          <>
            {formatWeekRange(weekStart, weekEnd)} · {quarterChip(weekStart)}
            {weekStart !== currentWeek ? (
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
        {!plan ? (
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
          <>
            {plan.summary || plan.isDeload ? (
              <Card tone="accent">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm leading-relaxed text-ink">
                    <span className="font-semibold text-accent">
                      {planSourceLabel(plan.source, plan.createdAt, settings.timezone)}:
                    </span>{" "}
                    {plan.summary}
                  </p>
                  {plan.isDeload ? <Chip tone="muted">Deload</Chip> : null}
                </div>
              </Card>
            ) : null}
            <ol className="flex flex-col gap-2.5">
              {plan.sessions.map((s) => {
                const r = reviewById.get(s.id);
                const notes = (r?.failedMovements ?? []).map((f) => shortfallNote(f.movement, f.planned, f.actual));
                return (
                  <DayCard
                    key={s.id}
                    session={s}
                    isToday={s.date === today}
                    shortfallNotes={notes}
                    status={dayStatus({
                      status: r?.status ?? s.status,
                      kind: s.kind,
                      date: s.date,
                      today,
                      hasShortfall: notes.length > 0,
                    })}
                  />
                );
              })}
            </ol>
          </>
        )}
      </div>
    </>
  );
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
