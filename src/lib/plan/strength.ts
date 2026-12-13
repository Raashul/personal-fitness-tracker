import type {
  LiftKey,
  PersonalRecord,
  RecordMetric,
  SessionLog,
  SetSpec,
  TrackedMovement,
} from "@/domain/types";

export const LIFT_RECORD: Record<LiftKey, RecordMetric> = {
  bench: "bench_1rm",
  squat: "squat_1rm",
  deadlift: "deadlift_1rm",
  ohp: "ohp_1rm",
};

export const MOVEMENT_NAME: Record<TrackedMovement, string> = {
  bench: "Bench",
  squat: "Squat",
  deadlift: "Deadlift",
  ohp: "OHP",
  pullup: "Pull-ups",
};

const roundHalf = (x: number) => Math.round(x * 2) / 2;

/** Epley estimate rounded to 0.5 lb; reps <= 1 returns the weight itself. */
export function estimate1RM(weightLb: number, reps: number): number {
  return roundHalf(reps <= 1 ? weightLb : weightLb * (1 + reps / 30));
}

/** Best estimated 1RM across a list of sets (bodyweight sets ignored). */
export function best1RMFromSets(sets: SetSpec[]): number | null {
  return maxOf(sets.map((s) => (s.weightLb !== null && s.weightLb > 0 ? estimate1RM(s.weightLb, s.reps) : null)));
}

export function maxOf(values: Array<number | null | undefined>): number | null {
  let best: number | null = null;
  for (const v of values) if (v != null && (best === null || v > best)) best = v;
  return best;
}

export function minOf(values: Array<number | null | undefined>): number | null {
  const neg = maxOf(values.map((v) => (v == null ? null : -v)));
  return neg === null ? null : -neg;
}

/** Every logged set of a tracked movement across the logs. */
export function loggedSets(logs: SessionLog[], movement: TrackedMovement): SetSpec[] {
  return logs.flatMap((l) => l.items.flatMap((i) => (i.type === "strength" && i.movement === movement ? i.sets : [])));
}

export function recordValues(records: PersonalRecord[], metric: RecordMetric): number[] {
  return records.filter((r) => r.metric === metric).map((r) => r.value);
}

/** Current best 1RM of a lift: the higher of any 1RM record and the best Epley estimate from logged sets. */
export function current1RM(lift: LiftKey, records: PersonalRecord[], logs: SessionLog[]): number | null {
  return maxOf([...recordValues(records, LIFT_RECORD[lift]), best1RMFromSets(loggedSets(logs, lift))]);
}
