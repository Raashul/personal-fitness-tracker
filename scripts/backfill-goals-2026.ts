// One-off: enters the 2026 Q1-Q3 goals tracked by hand before the app, each closed with its result.
// Idempotent: a goal already present (same quarter and label) is left alone.
//
//   npx tsx --conditions=react-server scripts/backfill-goals-2026.ts
//   PGLITE_DIR=<dir> or DATABASE_URL=<url> picks the database, as in src/db/client.ts.
import type { GoalDraft } from "../src/domain/types";
import { createDb } from "../src/db/client";
import { addGoal, closeGoal, listGoals } from "../src/db/repo";

type Past = Pick<GoalDraft, "quarter" | "label" | "baseline" | "target"> & { result: number };
type Shape = Pick<GoalDraft, "kind" | "lift" | "raceDistanceMi" | "unit" | "direction">;

const squat: Shape = { kind: "lift_1rm", lift: "squat", raceDistanceMi: null, unit: "lb", direction: "up" };
const bench: Shape = { ...squat, lift: "bench" };
const pullups: Shape = { kind: "pullup_reps", lift: null, raceDistanceMi: null, unit: "reps", direction: "up" };
const run: Shape = { kind: "run_distance", lift: null, raceDistanceMi: null, unit: "mi", direction: "up" };

const GOALS: [Shape, Past][] = [
  [run, { quarter: "2026-Q1", label: "Run 10 miles", baseline: null, target: 10, result: 10 }],
  [squat, { quarter: "2026-Q1", label: "Squat 1RM", baseline: null, target: 200, result: 195 }],
  [pullups, { quarter: "2026-Q1", label: "Pull-ups", baseline: null, target: 10, result: 10 }],
  [bench, { quarter: "2026-Q1", label: "Bench 1RM", baseline: null, target: 185, result: 185 }],
  [run, { quarter: "2026-Q2", label: "Half marathon", baseline: 10, target: 13.1, result: 13.1 }],
  [squat, { quarter: "2026-Q2", label: "Squat 1RM", baseline: 195, target: 215, result: 195 }],
  [bench, { quarter: "2026-Q2", label: "Bench 1RM", baseline: 185, target: 195, result: 195 }],
  [pullups, { quarter: "2026-Q2", label: "Pull-ups", baseline: 10, target: 12, result: 12 }],
  [squat, { quarter: "2026-Q3", label: "Squat 1RM", baseline: 195, target: 215, result: 215 }],
  [pullups, { quarter: "2026-Q3", label: "Pull-ups", baseline: 12, target: 13, result: 13 }],
  [bench, { quarter: "2026-Q3", label: "Bench 1RM", baseline: 195, target: 225, result: 205 }],
];

async function main() {
  const db = await createDb();
  for (const [shape, { result, ...past }] of GOALS) {
    const existing = await listGoals(db, { quarter: past.quarter, includeInactive: true });
    if (existing.some((g) => g.label === past.label)) {
      console.log(`skip   ${past.quarter} ${past.label}`);
      continue;
    }
    const goal = await addGoal(db, { ...shape, ...past }, "Tracked by hand before the app");
    const closed = await closeGoal(db, goal.id, result);
    console.log(`${closed.status.padEnd(8)} ${past.quarter} ${past.label}: ${result} of ${past.target}`);
  }
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
