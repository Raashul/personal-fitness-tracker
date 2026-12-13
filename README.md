# Personal Fitness Tracker

> **Personal use only.** This is my own training app, built for one user: me. It isn't a product, isn't maintained for others, and isn't meant to be run, forked or deployed by anyone else.

A chat-first training coach that runs as an iPhone home-screen web app. I type or dictate what I did, what I want to change, or my goals for the quarter. An AI coach asks follow-up questions, then proposes a structured change (a logged session, a swapped day, a new goal) that I save with one tap. Every Sunday it reviews the week and replans the next one around what I actually did.

<p>
  <img src="docs/screenshots/chat.png" width="200" alt="Chat with the coach" />
  <img src="docs/screenshots/week.png" width="200" alt="Week plan" />
  <img src="docs/screenshots/goals.png" width="200" alt="Quarter goals" />
  <img src="docs/screenshots/history.png" width="200" alt="History charts" />
</p>

## Stack

Next.js 16 · React 19 · TypeScript · Tailwind CSS 4 · Postgres (Supabase) with Drizzle ORM · Claude via OpenRouter · Vercel with a weekly cron

Product decisions live in [DESIGN.md](DESIGN.md).
