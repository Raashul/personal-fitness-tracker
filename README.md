# Personal Fitness Tracker

> **Personal use only.** This is my own training app, built for one user: me. It isn't a product, isn't maintained for others, and isn't meant to be run, forked or deployed by anyone else.

A chat-first training coach that runs as an iPhone home-screen web app. I type or dictate what I did, what I want to change, or my goals for the quarter. An AI coach asks follow-up questions, then proposes a structured change (a logged session, a swapped day, a new goal) that I save with one tap. Every Saturday night it reviews the week and replans the next one around what I actually did.

<p>
  <img src="docs/screenshots/chat.png" width="200" alt="Chat with the coach" />
  <img src="docs/screenshots/week.png" width="200" alt="Week plan" />
  <img src="docs/screenshots/goals.png" width="200" alt="Quarter goals" />
  <img src="docs/screenshots/history.png" width="200" alt="History charts" />
</p>

## Stack

Next.js 16 · React 19 · TypeScript · Tailwind CSS 4 · Postgres (Supabase) with Drizzle ORM · Claude via OpenRouter (voice transcribed by Gemini Flash Lite, also via OpenRouter) · Vercel with a weekly cron

Product decisions live in [DESIGN.md](DESIGN.md).

## Deploy

Production: https://personal-fitness-tracker-three-beta.vercel.app (Vercel project `personal-fitness-tracker`, linked in `.vercel/`).

Production runs on Vercel (Hobby plan, functions in Washington, D.C., `iad1`) against a Supabase Postgres database (free plan, US East), so the functions sit next to the database. Local `npm run dev` uses the same database by default, so the phone and the laptop see the same data. From Kathmandu every local query crosses to US East, so local pages load slower than production.

### Environment variables

Set these in Vercel (Production) and in `.env.local`. `.env.example` lists them all.

| Variable | Notes |
| --- | --- |
| `DATABASE_URL` | Supabase **transaction pooler** URL (port 6543, user `postgres.<project-ref>`). The direct `db.<ref>.supabase.co` host is IPv6-only and Vercel can't reach it. |
| `APP_PASSWORD` | Login password. Production refuses to start a session without it. |
| `AUTH_SECRET` | Long random string that signs the session cookie. Changing it signs every device out. |
| `CRON_SECRET` | Long random string. Vercel Cron sends it as a Bearer token to `/api/cron/weekly`. |
| `OPENROUTER_API_KEY` | Coach and voice transcription. |
| `OPENROUTER_MODEL` | Chat model. `OPENROUTER_PLAN_MODEL` and `OPENROUTER_TRANSCRIBE_MODEL` are optional. |
| `APP_TIMEZONE` | `Asia/Kathmandu`. Vercel runs in UTC. |

Generate a secret with `openssl rand -base64 32`. Add or change a variable with `vercel env add NAME production` (it reads the value from stdin), then redeploy.

### Redeploy

Deploys go from this folder through the Vercel CLI; there is no Git integration.

```bash
vercel deploy --prod
```

`.vercelignore` keeps `.env*`, `.data/`, `backups/` and the e2e output out of the upload. Migrations in `drizzle/` run on each function's first request, so a schema change ships with the deploy.

### Limits on Vercel Hobby

- The weekly replan cron (`vercel.json`) runs once a week. Hobby crons fire somewhere within the scheduled hour, not on the minute.
- Request bodies are capped at 4.5 MB, so a voice recording stops at 2 minutes.
- Functions run for up to 300 s; the routes ask for 60–120 s.

### Copy local data into Postgres

`scripts/push-local-to-postgres.ts` copies every table from a PGlite folder into `DATABASE_URL`, keeping ids and timestamps. It reads a temp copy of the folder, so a running `next dev` can stay up. It writes a JSON backup to `backups/` (git-ignored), migrates the target, copies everything in one transaction, reads it back, and commits only if every table matches.

```bash
npm run db:push-local -- --dry-run
```

`--dry-run` writes the backup and prints row counts without touching Postgres. Without it the script refuses a target that already has rows. `--force` replaces the target's rows with the local ones (everything logged in production since is lost). `--from <dir>` reads a different PGlite folder.

### Shared data vs. throwaway data locally

With `DATABASE_URL` in `.env.local`, local dev reads and writes the real data. For throwaway testing, point a single run at a scratch PGlite folder instead:

```bash
DATABASE_URL= PGLITE_DIR=.data/scratch npm run dev
```

An empty `DATABASE_URL` in the shell wins over `.env.local`. Leave out `PGLITE_DIR` to use `.data/pglite`, the pre-Supabase data (kept as a backup). The Playwright suite always runs against its own temp PGlite folders in `e2e/.tmp`, whatever `.env.local` says.
