// Constants shared by playwright.config.ts, global setup, the seed script and the specs.
import path from "node:path";

export const ROOT = path.resolve(__dirname, "../..");
/** Throwaway state for one run: seeded PGlite folders. Deleted at the start of every run. */
export const TMP_DIR = path.join(ROOT, "e2e/.tmp");
export const TEMPLATE_DB = path.join(TMP_DIR, "db-template");
export const dbDirFor = (project: string) => path.join(TMP_DIR, `db-${project}`);

export const TIMEZONE = "Asia/Kathmandu";
/** `next start` runs in production mode, where login is always on; this is the test-only password. */
export const E2E_PASSWORD = "e2e-password";
export const E2E_AUTH_SECRET = "e2e-auth-secret-not-for-production";

/** Fake OpenRouter (Anthropic Messages API) that the app server calls instead of the real coach. */
export const FAKE_COACH_PORT = 3290;
export const FAKE_COACH_URL = `http://127.0.0.1:${FAKE_COACH_PORT}`;

/** One app server, with its own database, per browser project. */
export const PROJECT_PORTS = { desktop: 3201, iphone: 3202, pixel: 3203 } as const;
export type ProjectName = keyof typeof PROJECT_PORTS;

/** E2E_LIVE=1 runs only the @live specs, against the real coach from .env.local. */
export const LIVE = process.env.E2E_LIVE === "1";
