// Presentational formatting. Pure functions only: safe in server and client components.
import type {
  GoalChange,
  GoalKind,
  GoalUnit,
  IsoDate,
  LoggedItem,
  PlannedItem,
  PlanSource,
  RecordMetric,
  SessionKind,
  SessionStatus,
  SetSpec,
  TimeOff,
  TrackedMovement,
} from "@/domain/types";
import {
  daysBetween,
  quarterWeeks,
  trainingQuarterOf,
  weekNumberInQuarter,
  weekStartOf,
} from "@/lib/dates";

// ---------------------------------------------------------------- numbers

/** 4 → "4", 13.1 → "13.1", 6.256 → "6.26". */
export function formatNumber(n: number, maxDecimals = 2): string {
  const f = 10 ** maxDecimals;
  return String(Math.round(n * f) / f);
}

/** Seconds per mile → "8:05". */
export function formatPace(secPerMi: number): string {
  const total = Math.round(secPerMi);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** Seconds → "32:10" or "1:45:00". */
export function formatDuration(sec: number): string {
  const total = Math.round(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

export function formatGoalValue(value: number, unit: GoalUnit): string {
  switch (unit) {
    case "lb":
      return `${formatNumber(value, 1)} lb`;
    case "reps":
      return `${formatNumber(value, 0)} reps`;
    case "mi":
      return `${formatNumber(value)} mi`;
    case "sec":
      return formatDuration(value);
    case "sec_per_mi":
      return `${formatPace(value)}/mi`;
    case "mi_per_week":
      return `${formatNumber(value, 1)} mi/wk`;
  }
}

// ---------------------------------------------------------------- sets and items

/**
 * Planned sets, compacted:
 * 205×5 ×3 → "205 × 5 × 3"; 205×5,5,4 → "205 × 5, 5, 4"; BW 11,10,9 → "11, 10, 9"; BW 8 ×3 → "8 × 3".
 * Mixed weights are grouped by consecutive weight and joined with " / ".
 */
export function formatSets(sets: SetSpec[]): string {
  const groups: SetSpec[][] = [];
  for (const s of sets) {
    const last = groups[groups.length - 1];
    if (last && last[0].weightLb === s.weightLb) last.push(s);
    else groups.push([s]);
  }
  return groups.map(formatSameWeight).join(" / ");
}

function formatSameWeight(sets: SetSpec[]): string {
  const w = sets[0].weightLb;
  const reps = sets.map((s) => s.reps);
  const allEqual = reps.every((r) => r === reps[0]);
  const repsText = allEqual && reps.length > 1 ? `${reps[0]} × ${reps.length}` : reps.join(", ");
  return w === null ? repsText : `${formatNumber(w, 1)} × ${repsText}`;
}

/** Logged sets, every set listed so each can be highlighted: "205 × 5, 5, 4". */
export function formatLoggedSets(sets: SetSpec[]): string {
  const groups: SetSpec[][] = [];
  for (const s of sets) {
    const last = groups[groups.length - 1];
    if (last && last[0].weightLb === s.weightLb) last.push(s);
    else groups.push([s]);
  }
  return groups
    .map((g) => {
      const reps = g.map((s) => s.reps).join(", ");
      return g[0].weightLb === null ? reps : `${formatNumber(g[0].weightLb, 1)} × ${reps}`;
    })
    .join(" / ");
}

export function formatPaceRange(p: { min: number; max: number }): string {
  return p.min === p.max ? `${formatPace(p.min)}/mi` : `${formatPace(p.min)}–${formatPace(p.max)}/mi`;
}

const RUN_LABEL: Record<string, string> = {
  easy: "easy",
  long: "long",
  tempo: "tempo",
  intervals: "intervals",
  race: "race",
  test: "test",
};

/** One planned item as "Exercise" + "targets". */
export function formatPlannedItem(item: PlannedItem): { label: string; detail: string } {
  switch (item.type) {
    case "strength":
      return { label: item.exercise, detail: (item.isTest ? "Test · " : "") + formatSets(item.sets) };
    case "accessory":
      return { label: item.exercise, detail: item.prescription };
    case "run": {
      const dist = `${formatNumber(item.distanceMi)} mi`;
      const detail = item.structure
        ? `${dist} · ${item.structure}`
        : item.paceSecPerMi
          ? `${dist} @ ${formatPaceRange(item.paceSecPerMi)}`
          : `${dist} ${RUN_LABEL[item.runType]}`;
      return { label: `Run · ${capitalize(RUN_LABEL[item.runType])}`, detail };
    }
  }
}

export function formatLoggedItem(item: LoggedItem): { label: string; detail: string } {
  switch (item.type) {
    case "strength":
      return { label: item.exercise, detail: formatLoggedSets(item.sets) };
    case "accessory":
      return { label: item.exercise, detail: item.done ? (item.detail ?? "Done") : "Skipped" };
    case "run": {
      const parts = [`${formatNumber(item.distanceMi)} mi`];
      if (item.durationSec) {
        parts.push(formatDuration(item.durationSec));
        parts.push(`${formatPace(item.durationSec / item.distanceMi)}/mi`);
      }
      // The coach often repeats the pace in detail ("avg 9:36/mi"); don't show it twice.
      if (item.detail && !parts.some((p) => p.includes("/mi") && item.detail!.includes(p))) parts.push(item.detail);
      return { label: `Run · ${capitalize(RUN_LABEL[item.runType])}`, detail: parts.join(" · ") };
    }
  }
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// ---------------------------------------------------------------- shortfalls

export interface Shortfall {
  /** Indexes into the logged sets that fell short of the planned reps. */
  shortSets: number[];
  /** Planned sets that were not done at all. */
  missingSets: number;
}

function findPlannedStrength(
  planned: PlannedItem[],
  item: Extract<LoggedItem, { type: "strength" }>,
): Extract<PlannedItem, { type: "strength" }> | undefined {
  const strength = planned.filter(
    (p): p is Extract<PlannedItem, { type: "strength" }> => p.type === "strength",
  );
  if (item.movement) {
    const byMovement = strength.find((p) => p.movement === item.movement);
    if (byMovement) return byMovement;
  }
  const name = item.exercise.trim().toLowerCase();
  return strength.find((p) => p.exercise.trim().toLowerCase() === name);
}

/**
 * Compare a logged strength item against the planned session. A set is short when it
 * has fewer reps than the planned set at the same position, at the same or lower weight.
 * Returns null when nothing was planned for it or it met the plan.
 */
export function findShortfall(planned: PlannedItem[] | null, item: LoggedItem): Shortfall | null {
  if (!planned || item.type !== "strength") return null;
  const plan = findPlannedStrength(planned, item);
  if (!plan) return null;
  const shortSets: number[] = [];
  item.sets.forEach((actual, i) => {
    const target = plan.sets[i];
    if (!target) return;
    const lighterOrEqual =
      target.weightLb === null || actual.weightLb === null || actual.weightLb <= target.weightLb;
    if (lighterOrEqual && actual.reps < target.reps) shortSets.push(i);
  });
  const missingSets = Math.max(0, plan.sets.length - item.sets.length);
  return shortSets.length || missingSets ? { shortSets, missingSets } : null;
}

// ---------------------------------------------------------------- dates

function utc(date: IsoDate): Date {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function fmt(date: IsoDate, opts: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat("en-US", { ...opts, timeZone: "UTC" }).format(utc(date));
}

/** "Mon, Dec 14" */
export function formatDay(date: IsoDate): string {
  return fmt(date, { weekday: "short", month: "short", day: "numeric" });
}

/** "Dec 14" */
export function formatShortDate(date: IsoDate): string {
  return fmt(date, { month: "short", day: "numeric" });
}

/** "Sunday, December 13" */
export function formatLongDate(date: IsoDate): string {
  return fmt(date, { weekday: "long", month: "long", day: "numeric" });
}

/** "Mon" */
export function formatWeekday(date: IsoDate): string {
  return fmt(date, { weekday: "short" });
}

/** "Dec 14 – 20" or "Dec 28 – Jan 3" */
export function formatWeekRange(weekStart: IsoDate, weekEnd: IsoDate): string {
  const sameMonth = weekStart.slice(0, 7) === weekEnd.slice(0, 7);
  return `${formatShortDate(weekStart)} – ${sameMonth ? fmt(weekEnd, { day: "numeric" }) : formatShortDate(weekEnd)}`;
}

/** An ISO timestamp as a calendar date in the user's timezone. */
export function isoDateInZone(timestamp: string, timezone: string): IsoDate {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(timestamp));
}

/** "Q1 · Week 3 of 13" for the training week containing today. */
export function quarterChip(today: IsoDate): string {
  const weekStart = weekStartOf(today);
  const q = trainingQuarterOf(weekStart);
  const total = quarterWeeks(q).length;
  return `${q.slice(5)} · Week ${weekNumberInQuarter(weekStart)} of ${total}`;
}

// ---------------------------------------------------------------- week status

export type DayStatus = "done" | "short" | "missed" | "skipped" | "today" | "planned" | "rest";

export function dayStatus(input: {
  status: SessionStatus;
  kind: SessionKind;
  date: IsoDate;
  today: IsoDate;
  hasShortfall: boolean;
}): DayStatus {
  const { status, kind, date, today, hasShortfall } = input;
  if (kind === "rest") return "rest";
  if (status === "partial") return "short";
  if (status === "done") return hasShortfall ? "short" : "done";
  if (status === "missed") return "missed";
  if (status === "skipped") return "skipped";
  if (date < today) return "missed";
  if (date === today) return "today";
  return "planned";
}

export const DAY_STATUS_LABEL: Record<DayStatus, string> = {
  done: "Done",
  short: "Short",
  missed: "Missed",
  skipped: "Skipped",
  today: "Today",
  planned: "Planned",
  rest: "Rest",
};

const TIME_OFF_LABEL: Record<TimeOff["kind"], string> = {
  travel: "Travel",
  holiday: "Holiday",
  sick: "Sick",
  injury: "Injured",
  other: "Time off",
};

/** The time off covering a date, if any. */
export function timeOffOn(date: IsoDate, timeOff: TimeOff[]): TimeOff | null {
  return timeOff.find((t) => t.start <= date && date <= t.end) ?? null;
}

/** A rest day's title: the time-off reason ("Travel", "Sick") when there is one, else the session's own. */
export function restTitle(session: { title: string }, off: TimeOff | null): string {
  return off ? TIME_OFF_LABEL[off.kind] : session.title;
}

// ---------------------------------------------------------------- goals

/** Share of the way from baseline to target, clamped to [0, 1]. Works for both directions. */
export function goalProgress(baseline: number | null, target: number, current: number | null): number {
  if (current === null || baseline === null) return 0;
  const span = target - baseline;
  if (span === 0) return current === target ? 1 : 0;
  return Math.min(1, Math.max(0, (current - baseline) / span));
}

/** A goal value on a tag: bare pounds ("225"), other units in full ("12 reps", "13.1 mi"). */
export function formatMarkValue(value: number, unit: GoalUnit): string {
  return unit === "lb" ? formatNumber(value, 1) : formatGoalValue(value, unit);
}

/** A goal on a tag: "Squat 225", "Pull-ups 12 reps"; a lift label's trailing "1RM" is implied by the number. */
export function goalTag(goal: { label: string; unit: GoalUnit }, value: number): string {
  return `${goal.label.replace(/\s*1RM$/i, "")} ${formatMarkValue(value, goal.unit)}`;
}

/** Time left to a goal moment: days within the 3-week planning window, whole weeks beyond. */
export function goalCountdown(today: IsoDate, date: IsoDate): { n: number; unit: string } {
  const days = Math.max(0, daysBetween(today, date));
  if (days <= 21) return { n: days, unit: days === 1 ? "day" : "days" };
  const weeks = Math.round(days / 7);
  return { n: weeks, unit: weeks === 1 ? "wk" : "wks" };
}

export type GoalGroup = "Strength" | "Running" | "Body weight";

export function goalGroup(kind: GoalKind): GoalGroup {
  switch (kind) {
    case "lift_1rm":
    case "pullup_reps":
      return "Strength";
    case "run_distance":
    case "race_time":
    case "pace":
    case "weekly_mileage":
      return "Running";
    case "bodyweight":
      return "Body weight";
  }
}

// ---------------------------------------------------------------- records

const RECORD_INFO: Record<RecordMetric, { label: string; unit: GoalUnit }> = {
  bench_1rm: { label: "Bench 1RM", unit: "lb" },
  squat_1rm: { label: "Squat 1RM", unit: "lb" },
  deadlift_1rm: { label: "Deadlift 1RM", unit: "lb" },
  ohp_1rm: { label: "OHP 1RM", unit: "lb" },
  pullup_max_reps: { label: "Max pull-ups", unit: "reps" },
  longest_run_mi: { label: "Longest run", unit: "mi" },
  race_5k_sec: { label: "5K", unit: "sec" },
  race_10k_sec: { label: "10K", unit: "sec" },
  race_half_sec: { label: "Half marathon", unit: "sec" },
  race_full_sec: { label: "Marathon", unit: "sec" },
  weekly_mileage_mi: { label: "Weekly mileage", unit: "mi_per_week" },
};

export function formatRecord(metric: RecordMetric, value: number): { label: string; value: string } {
  const info = RECORD_INFO[metric];
  return { label: info.label, value: formatGoalValue(value, info.unit) };
}

// ---------------------------------------------------------------- charts

/** Per-week value from logs: the max (bests) or the sum (mileage) of per-log values. */
export function weeklySeries<T extends { date: IsoDate }>(
  entries: T[],
  weekStarts: IsoDate[],
  valueOf: (entry: T) => number | null,
  combine: "max" | "sum",
): Array<{ weekStart: IsoDate; value: number | null }> {
  const byWeek = new Map<IsoDate, number>();
  for (const e of entries) {
    const v = valueOf(e);
    if (v === null) continue;
    const w = weekStartOf(e.date);
    const prev = byWeek.get(w);
    byWeek.set(w, prev === undefined ? v : combine === "max" ? Math.max(prev, v) : prev + v);
  }
  return weekStarts.map((weekStart) => ({ weekStart, value: byWeek.get(weekStart) ?? null }));
}

// ---------------------------------------------------------------- week screen

export const MOVEMENT_LABEL: Record<TrackedMovement, string> = {
  bench: "Bench",
  squat: "Squat",
  deadlift: "Deadlift",
  ohp: "OHP",
  pullup: "Pull-ups",
};

/** "Bench 205 × 5, 5, 4 (planned 205 × 5 × 3)" */
export function shortfallNote(movement: TrackedMovement, planned: SetSpec[], actual: SetSpec[]): string {
  return `${MOVEMENT_LABEL[movement]} ${formatLoggedSets(actual)} (planned ${formatSets(planned)})`;
}

/** The number a day row leads with, from its first item: "190 × 5 × 3", "8 mi", "3 × 12". */
export function sessionHeadline(items: PlannedItem[]): string | null {
  const first = items[0];
  if (!first) return null;
  switch (first.type) {
    case "strength": {
      // A ramp to a top set ("135 × 3 / 155 × 2 / … / 185 × 1") is too long for a row; name the top set.
      const weights = new Set(first.sets.map((x) => x.weightLb));
      if (weights.size <= 1) return formatSets(first.sets);
      const top = first.sets.reduce((a, b) => ((b.weightLb ?? 0) > (a.weightLb ?? 0) ? b : a));
      return `top ${formatSets([top])}`;
    }
    case "run":
      return `${formatNumber(first.distanceMi)} mi`;
    case "accessory":
      return first.prescription;
  }
}

/** A week's load against the usual: "+16%", "−36%", "0%", or "—" with no baseline. */
export function formatVsUsual(pct: number | null): string {
  if (pct === null) return "—";
  return pct > 0 ? `+${pct}%` : pct < 0 ? `−${-pct}%` : "0%";
}

/** Prefix for the week's coach summary: "Replanned Sunday", "Updated in chat", … */
export function planSourceLabel(source: PlanSource, createdAt: string, timezone: string): string {
  switch (source) {
    case "weekly":
      return `Replanned ${new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: timezone }).format(new Date(createdAt))}`;
    case "on_demand":
      return "Replanned";
    case "chat_change":
      return "Updated in chat";
    case "initial":
      return "New plan";
  }
}

/** One line for the goal-change log: "Bench 1RM: 235 lb → 225 lb". */
export function describeGoalChange(c: Pick<GoalChange, "op" | "before" | "after">): string {
  const { before, after } = c;
  if (c.op === "add" && after) return `Added ${after.label}: ${formatGoalValue(after.target, after.unit)}`;
  if (c.op === "drop" && before) return `Dropped ${before.label}`;
  if (before && after) {
    return `${after.label}: ${formatGoalValue(before.target, before.unit)} → ${formatGoalValue(after.target, after.unit)}`;
  }
  const g = after ?? before;
  return g ? `${c.op === "drop" ? "Dropped" : "Changed"} ${g.label}` : "Goal changed";
}
