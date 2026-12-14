// Database handle. DATABASE_URL set → Postgres (Supabase). Unset → PGlite on disk
// at .data/pglite, so local dev needs no server. Tests use createDb({ memory: true }).
import "server-only";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

const MIGRATIONS = "./drizzle";

export async function createDb(opts: { url?: string; memory?: boolean } = {}): Promise<Db> {
  const url = opts.url ?? (opts.memory ? undefined : process.env.DATABASE_URL);
  if (url) {
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    const postgres = (await import("postgres")).default;
    // Supabase's transaction pooler (port 6543) has no prepared statements and wants TLS. Each
    // serverless instance keeps a small pool that closes when idle; the pooler multiplexes them.
    // The pooler also hangs forever on pipelined queries, which postgres.js sends whenever more
    // queries are in flight than the pool has connections, so send one query per connection at a time.
    const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
    const sql = postgres(url, {
      prepare: false,
      max: 3,
      max_pipeline: 1,
      idle_timeout: 20,
      connect_timeout: 10,
      ssl: local ? false : "require",
      onnotice: () => {}, // migrate's "already exists, skipping" on every cold start
    });
    const db = drizzle(sql, { schema });
    await migrate(db, { migrationsFolder: MIGRATIONS });
    return db as unknown as Db;
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  let client: InstanceType<typeof PGlite>;
  if (opts.memory) {
    client = new PGlite();
  } else {
    const dir = process.env.PGLITE_DIR ?? "./.data/pglite";
    // PGlite creates the data dir itself but not its parents (.data on a fresh checkout).
    const { mkdir } = await import("node:fs/promises");
    const { dirname } = await import("node:path");
    await mkdir(dirname(dir), { recursive: true });
    client = new PGlite(dir);
  }
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: MIGRATIONS });
  return db as unknown as Db;
}

const globalForDb = globalThis as unknown as { __db?: Promise<Db> };

/** Process-wide singleton (survives Next.js dev hot reloads). */
export function getDb(): Promise<Db> {
  // A failed start (bad DATABASE_URL, locked dir) is retried on the next call instead of cached forever.
  globalForDb.__db ??= createDb().catch((e) => {
    globalForDb.__db = undefined;
    throw e;
  });
  return globalForDb.__db;
}
