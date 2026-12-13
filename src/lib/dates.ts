// Calendar helpers. All dates are YYYY-MM-DD strings; arithmetic is done in UTC
// so it never shifts across DST. "Today" is computed in the user's timezone.
import type { IsoDate, QuarterId, Weekday } from "@/domain/types";

const DAY_MS = 86_400_000;

function toUtc(date: IsoDate): Date {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function fromUtc(d: Date): IsoDate {
  return d.toISOString().slice(0, 10);
}

/** Today's date in the given IANA timezone. */
export function today(timezone: string, now: Date = new Date()): IsoDate {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function addDays(date: IsoDate, days: number): IsoDate {
  return fromUtc(new Date(toUtc(date).getTime() + days * DAY_MS));
}

/** Whole days from a to b (b - a). */
export function daysBetween(a: IsoDate, b: IsoDate): number {
  return Math.round((toUtc(b).getTime() - toUtc(a).getTime()) / DAY_MS);
}

/** ISO weekday: 1 = Monday … 7 = Sunday. */
export function weekdayOf(date: IsoDate): Weekday {
  const js = toUtc(date).getUTCDay(); // 0 = Sunday
  return js === 0 ? 7 : js;
}

/** The Sunday that starts the week containing date. Weeks run Sunday to Saturday. */
export function weekStartOf(date: IsoDate): IsoDate {
  return addDays(date, -(weekdayOf(date) % 7));
}

/** Weeks the coach keeps planned: this week and the next two. */
export const PLAN_HORIZON_WEEKS = 3;

/** Start dates (Sundays) of the planning window for today, oldest first. */
export function planWindow(today: IsoDate): IsoDate[] {
  const start = weekStartOf(today);
  return Array.from({ length: PLAN_HORIZON_WEEKS }, (_, i) => addDays(start, i * 7));
}

/** The 7 dates Sun..Sat of the week starting at weekStart. */
export function weekDates(weekStart: IsoDate): IsoDate[] {
  return Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
}

export function quarterOf(date: IsoDate): QuarterId {
  const [y, m] = date.split("-").map(Number);
  return `${y}-Q${Math.floor((m - 1) / 3) + 1}`;
}

export function quarterStart(q: QuarterId): IsoDate {
  const [y, n] = [Number(q.slice(0, 4)), Number(q.slice(-1))];
  return `${y}-${String((n - 1) * 3 + 1).padStart(2, "0")}-01`;
}

/** Last calendar day of the quarter. */
export function quarterEnd(q: QuarterId): IsoDate {
  const [y, n] = [Number(q.slice(0, 4)), Number(q.slice(-1))];
  const next = n === 4 ? `${y + 1}-01-01` : `${y}-${String(n * 3 + 1).padStart(2, "0")}-01`;
  return addDays(next, -1);
}

/**
 * A training week belongs to the quarter that contains its Sunday.
 * Q1 2027 therefore runs from the week of Sun Jan 3 to the week of Sun Mar 28 (13 weeks).
 */
export function trainingQuarterOf(weekStart: IsoDate): QuarterId {
  return quarterOf(weekStartOf(weekStart));
}

/** Start dates (Sundays) of every training week in the quarter, in order. */
export function quarterWeeks(q: QuarterId): IsoDate[] {
  const start = quarterStart(q);
  const end = quarterEnd(q);
  let first = weekStartOf(start);
  if (first < start) first = addDays(first, 7);
  const out: IsoDate[] = [];
  for (let d = first; d <= end; d = addDays(d, 7)) out.push(d);
  return out;
}

/** 1-based week number of weekStart within its training quarter. */
export function weekNumberInQuarter(weekStart: IsoDate): number {
  const start = weekStartOf(weekStart);
  return quarterWeeks(trainingQuarterOf(start)).indexOf(start) + 1;
}

export function nextQuarter(q: QuarterId): QuarterId {
  const [y, n] = [Number(q.slice(0, 4)), Number(q.slice(-1))];
  return n === 4 ? `${y + 1}-Q1` : `${y}-Q${n + 1}`;
}
