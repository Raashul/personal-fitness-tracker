import type {
  IsoDate,
  LoggedItem,
  PlannedSession,
  SessionKind,
  SessionLog,
  SessionReview,
  SessionStatus,
  SetSpec,
  TrackedMovement,
  WeekPlan,
  WeekReview,
} from "@/domain/types";
import { TrackedMovement as TrackedMovementEnum } from "@/domain/types";
import { PLAN_TUNING } from "./tuning";

type LogKind = "run" | "strength" | "mixed" | "other";
type FailedMovement = SessionReview["failedMovements"][number];

function logKind(log: SessionLog): LogKind {
  const run = log.items.some((i) => i.type === "run");
  const lift = log.items.some((i) => i.type !== "run");
  if (run && lift) return "mixed";
  return run ? "run" : lift ? "strength" : "other";
}

/** Whether a log with no plannedSessionId can fulfil a session of this kind on the same date. */
function kindsCompatible(session: SessionKind, log: LogKind): boolean {
  switch (session) {
    case "rest":
      return false;
    case "other":
      return true;
    case "strength":
      return log === "strength" || log === "mixed";
    case "run":
      return log === "run" || log === "mixed";
  }
}

/** "Triceps Pushdowns" and "tricep pushdown" compare equal. */
function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((t) => (t.length > 3 && t.endsWith("s") ? t.slice(0, -1) : t))
    .join(" ");
}

/** An actual set satisfies a planned set when it was at least as heavy and at least as many reps. */
function setMeets(planned: SetSpec, actual: SetSpec): boolean {
  const weightOk = planned.weightLb === null || (actual.weightLb !== null && actual.weightLb >= planned.weightLb);
  return weightOk && actual.reps >= planned.reps;
}

/** True when every planned set can be paired with a distinct actual set that meets it (bipartite matching). */
function allPlannedSetsMet(planned: SetSpec[], actual: SetSpec[]): boolean {
  const owner: Array<number | null> = actual.map(() => null);
  const assign = (p: number, seen: boolean[]): boolean => {
    for (let a = 0; a < actual.length; a++) {
      if (seen[a] || !setMeets(planned[p], actual[a])) continue;
      seen[a] = true;
      const prev = owner[a];
      if (prev === null || assign(prev, seen)) {
        owner[a] = p;
        return true;
      }
    }
    return false;
  };
  return planned.every((_, p) => assign(p, actual.map(() => false)));
}

/**
 * Compares a session's planned items with what was logged.
 * - Tracked lifts (non-test): all planned sets of a movement are pooled and matched against
 *   all logged sets of that movement. Logged but short → failed movement. Not logged → skipped.
 * - Test items only need to be logged: a test that comes up short is still a done test.
 * - Untracked strength and accessory items match by exercise name; accessory done=false is skipped.
 * - Runs: planned runs pair with logged runs longest-first; each needs runDoneFraction of the distance.
 */
function evaluateSession(session: PlannedSession, items: LoggedItem[]): { complete: boolean; failed: FailedMovement[] } {
  const strength = items.filter((i) => i.type === "strength");
  const names = new Set(
    items.flatMap((i) => (i.type === "run" || (i.type === "accessory" && !i.done) ? [] : [normalizeName(i.exercise)])),
  );
  let complete = true;
  const failed: FailedMovement[] = [];

  const plannedByMovement = new Map<TrackedMovement, SetSpec[]>();
  const plannedNames = new Map<TrackedMovement, Set<string>>();
  const testMovements = new Set<TrackedMovement>();
  for (const item of session.items) {
    if (item.type === "strength" && item.movement !== null) {
      const aliases = plannedNames.get(item.movement) ?? new Set<string>();
      aliases.add(normalizeName(item.exercise));
      plannedNames.set(item.movement, aliases);
      if (item.isTest) testMovements.add(item.movement);
      else plannedByMovement.set(item.movement, [...(plannedByMovement.get(item.movement) ?? []), ...item.sets]);
    } else if (item.type !== "run" && !names.has(normalizeName(item.exercise))) {
      complete = false;
    }
  }

  const actualFor = (m: TrackedMovement): SetSpec[] => {
    const byMovement = strength.filter((i) => i.movement === m);
    // Fall back to the exercise name when the log forgot to tag the movement.
    const tracked = byMovement.length
      ? byMovement
      : strength.filter((i) => i.movement === null && plannedNames.get(m)?.has(normalizeName(i.exercise)));
    return tracked.flatMap((i) => i.sets);
  };

  for (const m of TrackedMovementEnum.options) {
    const planned = plannedByMovement.get(m);
    if (!planned && !testMovements.has(m)) continue;
    const actual = actualFor(m);
    if (actual.length === 0) {
      complete = false;
    } else if (planned && !allPlannedSetsMet(planned, actual)) {
      complete = false;
      failed.push({ movement: m, planned, actual });
    }
  }

  const plannedRuns = session.items.flatMap((i) => (i.type === "run" ? [i.distanceMi] : [])).sort((a, b) => b - a);
  const loggedRuns = items.flatMap((i) => (i.type === "run" ? [i.distanceMi] : [])).sort((a, b) => b - a);
  plannedRuns.forEach((mi, idx) => {
    if ((loggedRuns[idx] ?? 0) < mi * PLAN_TUNING.runDoneFraction) complete = false;
  });

  return { complete, failed };
}

/**
 * Logs match sessions by log.plannedSessionId (or session.logId) first. A log with no
 * plannedSessionId, or one pointing at a session not in this plan (e.g. an older plan
 * version), falls back to the first unmatched session on the same date with a compatible kind.
 */
function matchLogs(plan: WeekPlan, logs: SessionLog[]): Map<string, SessionLog[]> {
  const ids = new Set(plan.sessions.map((s) => s.id));
  const used = new Set<string>();
  const matched = new Map<string, SessionLog[]>();
  for (const s of plan.sessions) {
    const byId = logs.filter((l) => !used.has(l.id) && (l.plannedSessionId === s.id || l.id === s.logId));
    byId.forEach((l) => used.add(l.id));
    if (byId.length) matched.set(s.id, byId);
  }
  for (const s of plan.sessions) {
    if (matched.has(s.id)) continue;
    const log = logs.find(
      (l) =>
        !used.has(l.id) &&
        (l.plannedSessionId === null || !ids.has(l.plannedSessionId)) &&
        l.date === s.date &&
        kindsCompatible(s.kind, logKind(l)),
    );
    if (log) {
      used.add(log.id);
      matched.set(s.id, [log]);
    }
  }
  return matched;
}

/**
 * Status precedence: a logged session is done/partial; else a stored "skipped" stays skipped;
 * else rest days are done once past (never missed); else past = missed, today/future = planned.
 */
function sessionStatus(session: PlannedSession, logged: boolean, complete: boolean, today: IsoDate): SessionStatus {
  if (logged) return complete ? "done" : "partial";
  if (session.status === "skipped") return "skipped";
  if (session.kind === "rest") return session.date < today ? "done" : "planned";
  return session.date < today ? "missed" : "planned";
}

/**
 * Compare a week's plan with what was logged. A planned session dated before
 * `today` with no matching log is "missed". A tracked lift whose actual reps at
 * the planned weight fell short is a failed movement.
 * `previousReview` lets it detect repeated failures (failed this week and last).
 */
export function reviewWeek(input: {
  plan: WeekPlan;
  logs: SessionLog[];
  today: IsoDate;
  previousReview: WeekReview | null;
}): WeekReview {
  const { plan, logs, today, previousReview } = input;
  const matched = matchLogs(plan, logs);

  const sessions: SessionReview[] = plan.sessions.map((s) => {
    const sessionLogs = matched.get(s.id) ?? [];
    const { complete, failed } = sessionLogs.length
      ? evaluateSession(s, sessionLogs.flatMap((l) => l.items))
      : { complete: false, failed: [] };
    return {
      plannedSessionId: s.id,
      date: s.date,
      title: s.title,
      status: sessionStatus(s, sessionLogs.length > 0, complete, today),
      logId: sessionLogs[0]?.id ?? null,
      failedMovements: failed,
    };
  });

  const failedIn = (review: { sessions: SessionReview[] }) =>
    new Set(review.sessions.flatMap((s) => s.failedMovements.map((f) => f.movement)));
  const now = failedIn({ sessions });
  const before = previousReview ? failedIn(previousReview) : new Set<TrackedMovement>();

  return {
    weekStart: plan.weekStart,
    sessions,
    missedSessionIds: sessions.filter((s) => s.status === "missed").map((s) => s.plannedSessionId),
    repeatedFailures: TrackedMovementEnum.options.filter((m) => now.has(m) && before.has(m)),
  };
}
