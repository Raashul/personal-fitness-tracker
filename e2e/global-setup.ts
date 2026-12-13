// Runs once per `playwright test`, before the per-project app servers start:
// 1. wipes e2e/.tmp, 2. builds the app (unless E2E_SKIP_BUILD=1), 3. seeds one PGlite folder and
// copies it for each project, 4. starts the fake coach (not in live mode).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { dbDirFor, FAKE_COACH_PORT, LIVE, PROJECT_PORTS, ROOT, TEMPLATE_DB, TIMEZONE, TMP_DIR } from "./support/env";
import { startFakeCoach } from "./support/fake-coach";

export default async function globalSetup() {
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
  fs.mkdirSync(TMP_DIR, { recursive: true });

  if (process.env.E2E_SKIP_BUILD === "1") {
    if (!fs.existsSync(`${ROOT}/.next/BUILD_ID`)) throw new Error("E2E_SKIP_BUILD=1 but there is no build in .next. Run without it once.");
    console.log("[e2e] E2E_SKIP_BUILD=1: reusing the existing .next build");
  } else {
    console.log("[e2e] next build …");
    execFileSync("npx", ["next", "build"], { cwd: ROOT, stdio: ["ignore", "ignore", "inherit"] });
  }

  execFileSync("npx", ["tsx", "--tsconfig", "./tsconfig.json", "e2e/seed.ts"], {
    cwd: ROOT,
    stdio: "inherit",
    env: {
      ...process.env,
      PGLITE_DIR: TEMPLATE_DB,
      APP_TIMEZONE: TIMEZONE,
      DATABASE_URL: "",
      NODE_OPTIONS: "--conditions=react-server",
    },
  });
  for (const project of Object.keys(PROJECT_PORTS)) fs.cpSync(TEMPLATE_DB, dbDirFor(project), { recursive: true });

  if (LIVE) return;
  const stop = await startFakeCoach(FAKE_COACH_PORT);
  return stop;
}
