import "server-only";
import { connection } from "next/server";
import type { IsoDate, Settings } from "@/domain/types";
import { getDb, type Db } from "@/db/client";
import { getSettings, listGoals, listLogs, listRecords, listTimeOff, listWeekPlans, listWeights } from "@/db/repo";
import { addDays, planWindow, PLAN_HORIZON_WEEKS, today } from "@/lib/dates";
import { assessGoals, goalMoments } from "@/lib/plan";

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Request-time base for every data screen: db handle, settings and today's date in the user's timezone. */
export async function loadBase() {
  await connection(); // live data and "today": never prerender
  const db = await getDb();
  const settings = await getSettings(db);
  return { db, settings, today: today(settings.timezone) };
}

export function firstParam(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

/** Window a goal assessment looks back over for logs, weights and time off. */
export const GOAL_LOOKBACK_DAYS = 7 * 16;

/**
 * Active goals with their assessments, the live plans of the planning window (this week and the
 * next two, whatever week a screen shows) and the goal moments found in them.
 */
export async function loadGoalMoments(db: Db, settings: Settings, today: IsoDate) {
  const since = addDays(today, -GOAL_LOOKBACK_DAYS);
  const window = planWindow(today);
  const [goals, records, logs, weights, timeOff, plans] = await Promise.all([
    listGoals(db),
    listRecords(db),
    listLogs(db, since, today),
    listWeights(db, since, today),
    listTimeOff(db, since, addDays(today, 200)),
    listWeekPlans(db, window[0], window[PLAN_HORIZON_WEEKS - 1]),
  ]);
  const assessments = assessGoals({ goals, records, logs, weights, timeOff, guardrails: settings.guardrails, today });
  return { goals, assessments, plans, moments: goalMoments({ goals, assessments, plans, today }) };
}
