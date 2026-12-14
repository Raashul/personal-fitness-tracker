import type { Metadata } from "next";
import { Suspense } from "react";
import { ChatView } from "@/components/chat/chat-view";
import type { GoalSummary, ProposalLookups } from "@/components/chat/proposal-bodies";
import type { PlannedSession } from "@/domain/types";
import { formatLongDate, quarterChip, timeOffOn } from "@/components/format";
import { TodayCard } from "@/components/today-card";
import { Chip, ScreenHeader, ScreenSkeleton } from "@/components/ui";
import { getWeekPlan, listGoals, listMessages, listTimeOff } from "@/db/repo";
import { addDays, weekStartOf } from "@/lib/dates";
import { sessionGoalMarks } from "@/lib/plan";
import { firstParam, loadBase, loadGoalMoments, type SearchParams } from "../_lib/load";

export const metadata: Metadata = { title: "Coach" };

/** Messages rendered on load; older ones are fetched as the user scrolls up. */
const FIRST_PAGE = 30;

export default function ChatPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense
      fallback={
        <>
          <ScreenHeader eyebrow=" " title="Coach" />
          <ScreenSkeleton rows={3} />
        </>
      }
    >
      <ChatScreen searchParams={searchParams} />
    </Suspense>
  );
}

async function ChatScreen({ searchParams }: { searchParams: SearchParams }) {
  const [{ db, settings, today }, sp] = await Promise.all([loadBase(), searchParams]);
  const weekStart = weekStartOf(today);
  const [messages, plan, lastWeek, goals, timeOff, goalState] = await Promise.all([
    listMessages(db, { limit: FIRST_PAGE + 1 }),
    getWeekPlan(db, weekStart),
    getWeekPlan(db, addDays(weekStart, -7)),
    listGoals(db, { includeInactive: true }),
    listTimeOff(db, today, today),
    loadGoalMoments(db, settings, today),
  ]);

  // Planned items for this and last week, so session-log cards can highlight shortfalls.
  const plannedById: ProposalLookups["plannedById"] = {};
  for (const p of [lastWeek, plan]) for (const s of p?.sessions ?? []) plannedById[s.id] = s.items;
  const goalsById: Record<string, GoalSummary> = {};
  for (const g of goals) goalsById[g.id] = { label: g.label, target: g.target, unit: g.unit };

  const session = plan?.sessions.find((s) => s.date === today) ?? null;
  const marksOf = (s: PlannedSession) => sessionGoalMarks(s, goalState.goals, goalState.assessments);
  const tomorrowDate = addDays(today, 1);
  const tomorrowSession = goalState.plans.flatMap((p) => p.sessions).find((s) => s.date === tomorrowDate) ?? null;
  const prefill = (firstParam(sp.prefill) ?? "").slice(0, 4000);

  return (
    <>
      <ScreenHeader eyebrow={formatLongDate(today)} title="Coach" right={<Chip tone="accent">{quarterChip(today)}</Chip>} />
      <ChatView
        initialMessages={messages.slice(-FIRST_PAGE)}
        hasEarlier={messages.length > FIRST_PAGE}
        lookups={{ plannedById, goalsById }}
        prefill={prefill}
        top={
          <TodayCard
            session={session}
            today={today}
            hasPlan={plan !== null}
            goals={session ? marksOf(session) : []}
            tomorrow={tomorrowSession ? { session: tomorrowSession, goals: marksOf(tomorrowSession) } : null}
            timeOff={timeOffOn(today, timeOff)}
          />
        }
      />
    </>
  );
}
