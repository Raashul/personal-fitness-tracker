// Copies every row of the local PGlite database into a Postgres database (Supabase), keeping
// ids and timestamps, and writes a JSON backup of the local data first.
//
//   npx tsx scripts/push-local-to-postgres.ts            # target: DATABASE_URL (env or .env.local)
//   npx tsx scripts/push-local-to-postgres.ts --dry-run  # backup + local row counts only
//   npx tsx scripts/push-local-to-postgres.ts --force    # replace whatever the target holds
//   --from <dir>   PGlite folder to read (default .data/pglite)
//
// The PGlite folder is copied to a temp dir and read from there, so a running `next dev` can keep
// its lock on the original. The target is migrated first. Without --force the script refuses a
// target that already has rows. The copy runs in one transaction and is read back and compared
// before it commits.
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { count } from "drizzle-orm";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { drizzle as drizzlePg } from "drizzle-orm/postgres-js";
import { migrate as migratePg } from "drizzle-orm/postgres-js/migrator";
import type { PgTable } from "drizzle-orm/pg-core";
import postgres from "postgres";
import * as schema from "../src/db/schema";

const MIGRATIONS = "./drizzle";
const TABLES: Record<string, PgTable> = {
  settings: schema.settings,
  goals: schema.goals,
  goal_changes: schema.goalChanges,
  personal_records: schema.personalRecords,
  week_plans: schema.weekPlans,
  session_logs: schema.sessionLogs,
  weight_entries: schema.weightEntries,
  time_off: schema.timeOff,
  chat_messages: schema.chatMessages,
};
const TIMESTAMP_KEYS = new Set(["createdAt", "updatedAt", "at"]);

type Row = Record<string, unknown>;
type Dump = Record<string, Row[]>;

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const fromIdx = args.indexOf("--from");
const fromDir = resolve(fromIdx >= 0 ? args[fromIdx + 1] : ".data/pglite");
const force = flag("--force");
const dryRun = flag("--dry-run");

/** Timestamps print differently in PGlite and Supabase ("+00" vs "+00:00"); compare instants. */
function normalize(rows: Row[]): string {
  const sorted = [...rows].sort((a, b) => String(a.id).localeCompare(String(b.id)));
  return JSON.stringify(
    sorted.map((r) =>
      Object.fromEntries(
        Object.entries(r).map(([k, v]) => [k, TIMESTAMP_KEYS.has(k) && typeof v === "string" ? new Date(v).toISOString() : v]),
      ),
    ),
  );
}

function hostOf(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname}:${u.port || 5432}${u.pathname}`;
  } catch {
    return "(unparseable URL)";
  }
}

function printCounts(local: Dump, target?: Dump) {
  const rows = Object.keys(TABLES).map((t) => ({
    table: t,
    local: local[t].length,
    ...(target ? { target: target[t].length, match: local[t].length === target[t].length ? "yes" : "NO" } : {}),
  }));
  console.table(rows);
}

async function readLocal(): Promise<Dump> {
  if (!existsSync(join(fromDir, "PG_VERSION"))) throw new Error(`No PGlite database at ${fromDir}`);
  const copy = mkdtempSync(join(tmpdir(), "pft-pglite-"));
  cpSync(fromDir, copy, { recursive: true });
  // A lock file copied from a running server would look like a live postmaster.
  rmSync(join(copy, "postmaster.pid"), { force: true });
  const client = new PGlite(copy);
  try {
    const db = drizzlePglite(client, { schema });
    await migratePglite(db, { migrationsFolder: MIGRATIONS });
    const dump: Dump = {};
    for (const [name, table] of Object.entries(TABLES)) dump[name] = (await db.select().from(table)) as Row[];
    return dump;
  } finally {
    await client.close();
    rmSync(copy, { recursive: true, force: true });
  }
}

function writeBackup(dump: Dump): string {
  mkdirSync("backups", { recursive: true });
  const file = join("backups", `local-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  writeFileSync(file, JSON.stringify({ from: fromDir, at: new Date().toISOString(), tables: dump }, null, 2));
  return file;
}

function targetUrl(): string {
  if (!process.env.DATABASE_URL && existsSync(".env.local")) process.loadEnvFile(".env.local");
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Set DATABASE_URL (or put it in .env.local) to the Supabase transaction-pooler URL.");
  return url;
}

async function push(local: Dump, url: string) {
  const isLocal = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
  const sql = postgres(url, { prepare: false, max: 1, ssl: isLocal ? false : "require", onnotice: () => {} });
  try {
    const db = drizzlePg(sql, { schema });
    console.log(`Migrating target ${hostOf(url)} …`);
    await migratePg(db, { migrationsFolder: MIGRATIONS });

    const existing: Record<string, number> = {};
    for (const [name, table] of Object.entries(TABLES)) existing[name] = (await db.select({ n: count() }).from(table))[0].n;
    const nonEmpty = Object.entries(existing).filter(([, n]) => n > 0);
    if (nonEmpty.length && !force) {
      console.table(existing);
      throw new Error("The target already has rows. Re-run with --force to replace them with the local data.");
    }

    const target: Dump = {};
    await db.transaction(async (tx) => {
      for (const [name, table] of Object.entries(TABLES)) {
        if (force) await tx.delete(table);
        const rows = local[name];
        for (let i = 0; i < rows.length; i += 200) await tx.insert(table).values(rows.slice(i, i + 200));
      }
      for (const [name, table] of Object.entries(TABLES)) target[name] = (await tx.select().from(table)) as Row[];
      const diff = Object.keys(TABLES).filter((t) => normalize(local[t]) !== normalize(target[t]));
      if (diff.length) {
        printCounts(local, target);
        throw new Error(`Read-back differs from the local data in: ${diff.join(", ")}. Rolled back.`);
      }
    });
    printCounts(local, target);
    console.log(`Done: every table matches, row for row. ${force && nonEmpty.length ? "(Replaced the target's previous rows.)" : ""}`);
  } finally {
    await sql.end();
  }
}

async function main() {
  console.log(`Reading ${fromDir} (from a temp copy) …`);
  const local = await readLocal();
  console.log(`Backup written to ${writeBackup(local)}`);
  if (dryRun) {
    printCounts(local);
    return;
  }
  await push(local, targetUrl());
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
