import { defineConfig, devices, type PlaywrightTestConfig } from "@playwright/test";
import {
  dbDirFor,
  E2E_AUTH_SECRET,
  E2E_PASSWORD,
  FAKE_COACH_URL,
  LIVE,
  PROJECT_PORTS,
  TIMEZONE,
  type ProjectName,
} from "./e2e/support/env";

// Each browser project gets its own `next start` server and its own seeded PGlite folder, so
// projects run in parallel without sharing chat history. Inside a project, tests run one at a
// time in file order (workers: 1), because the app is single-user and its state is global.
//
// `next dev` is not used: Next 16 refuses a second `next dev` in the same folder, and the
// user's own dev server (port 3100) usually holds that lock.

type WebServer = NonNullable<PlaywrightTestConfig["webServer"]>;

function appServer(project: ProjectName): WebServer {
  const port = PROJECT_PORTS[project];
  const coach: Record<string, string> = LIVE
    ? {} // .env.local supplies the real OPENROUTER_API_KEY
    : { OPENROUTER_API_KEY: "e2e-fake-key", OPENROUTER_BASE_URL: FAKE_COACH_URL };
  return {
    command: `npx next start -p ${port}`,
    url: `http://localhost:${port}/login`,
    reuseExistingServer: false,
    timeout: 60_000,
    stdout: "ignore",
    stderr: "pipe",
    env: {
      PGLITE_DIR: dbDirFor(project),
      DATABASE_URL: "",
      APP_TIMEZONE: TIMEZONE,
      // Production mode always requires login (see src/lib/auth.ts), so the suite sets a test password.
      APP_PASSWORD: E2E_PASSWORD,
      AUTH_SECRET: E2E_AUTH_SECRET,
      ...coach,
    },
  };
}

function project(name: ProjectName, device: (typeof devices)[string], browserName = device.defaultBrowserType) {
  return {
    name,
    workers: 1,
    webServer: appServer(name),
    use: { ...device, browserName, baseURL: `http://localhost:${PROJECT_PORTS[name]}` },
  };
}

export default defineConfig({
  testDir: "./e2e/specs",
  outputDir: "./e2e/.results",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: LIVE ? 180_000 : 30_000,
  expect: { timeout: LIVE ? 60_000 : 10_000 },
  ...(LIVE ? { grep: /@live/ } : { grepInvert: /@live/ }),
  reporter: [["list"], ["html", { outputFolder: "./e2e/.report", open: "never" }]],
  use: {
    locale: "en-US",
    timezoneId: TIMEZONE,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    project("desktop", devices["Desktop Chrome"]),
    // iPhone 15 screen, touch and user agent. Playwright 1.66's WebKit crashes on launch on macOS 14.2
    // ("Bus error: 10"), so this runs on Chromium unless E2E_WEBKIT=1 asks for the real engine.
    project("iphone", devices["iPhone 15"], process.env.E2E_WEBKIT === "1" ? "webkit" : "chromium"),
    project("pixel", devices["Pixel 7"]),
  ],
});
