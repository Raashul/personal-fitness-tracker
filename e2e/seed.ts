// Seeds one PGlite folder (PGLITE_DIR) through the app's own repository.
// Run by global setup before any app server starts, since PGlite allows one process per folder:
//   NODE_OPTIONS=--conditions=react-server npx tsx --tsconfig ./tsconfig.json e2e/seed.ts
// (react-server makes `import "server-only"` resolve to an empty module.)
import { createDb } from "@/db/client";
import * as repo from "@/db/repo";
import { addDays, weekStartOf } from "@/lib/dates";
import {
  currentWeekSessions,
  e2eToday,
  LAST_WEEK_SUMMARY,
  NEXT_WEEK_SUMMARY,
  nextWeekSessions,
  seededGoals,
  seededLogs,
  seededRecords,
  seededWeights,
  THIS_WEEK_SUMMARY,
  weekSessions,
} from "./support/data";

async function main() {
  if (!process.env.PGLITE_DIR) throw new Error("PGLITE_DIR must be set");
  if (!process.env.APP_TIMEZONE) throw new Error("APP_TIMEZONE must be set (it is stored in settings on first read)");
  const db = await createDb();
  const today = e2eToday();
  const weekStart = weekStartOf(today);

  await repo.getSettings(db); // stores the defaults, timezone from APP_TIMEZONE
  await repo.saveWeekPlan(
    db,
    { weekStart: addDays(weekStart, -7), isDeload: false, summary: LAST_WEEK_SUMMARY, sessions: weekSessions(addDays(weekStart, -7)) },
    "initial",
  );
  await repo.saveWeekPlan(db, { weekStart: weekStart, isDeload: false, summary: THIS_WEEK_SUMMARY, sessions: currentWeekSessions(today) }, "initial");
  await repo.saveWeekPlan(
    db,
    { weekStart: addDays(weekStart, 7), isDeload: false, summary: NEXT_WEEK_SUMMARY, sessions: nextWeekSessions(addDays(weekStart, 7)) },
    "initial",
  );
  for (const log of seededLogs(today)) await repo.addLog(db, log);
  for (const w of seededWeights(today)) await repo.upsertWeight(db, w);
  await repo.addRecords(db, seededRecords(today));
  for (const g of seededGoals(today)) await repo.addGoal(db, g, "seeded for e2e");

  await (db as unknown as { $client: { close(): Promise<void> } }).$client.close();
  console.log(`[e2e] seeded ${process.env.PGLITE_DIR} for ${today}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
