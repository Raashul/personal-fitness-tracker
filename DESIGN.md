# Personal Fitness Tracker — Design Decisions

Single-user app. Goal: a weekly plan I can follow blindly, which adjusts itself when I miss.

## Core principle: chat-first
The whole app is typed or spoken, not button-driven. No "Bench Press" / "Squat" buttons.
- One chat box: type, or tap the mic and talk. The app records, the server transcribes through OpenRouter (works in every browser, Brave included), and the text lands in the box to edit before sending. ✓ or Enter finishes, ✗ or Esc throws it away.
- The mic in the middle of the tab bar works from every screen: tap, talk, tap ✓ (or the mic again), and it lands in Chat already sent. The coach is told which screen I was on ("Goals · Q1 2027", "Week · Dec 13–19") so "this goal" or "this week" makes sense. The mic inside the chat box still drops the text in the box to edit first.
- Everything goes through it: logging sessions, logging weight, setting goals, editing goals, marking time off, asking for a replan.
- The AI asks follow-up questions until the log is complete. It only stops early if I say "skip".
- Before saving, it shows a structured summary card. Nothing is saved until I tap Save (or fix it in chat).
- The screens (week plan, goals, history) are read-only views of the structured data, plus a way into the chat.

## Coach persona
The AI acts like a real trainer: flexible by default, firm only where it matters.
- Any change can be made in chat: "run instead of legs today", "swap Thu and Fri", "skip arms", "I'm away this weekend".
  The coach updates the week calendar itself (shows the before → after for the days that change, I tap Apply).
- It says out loud if it has concerns (stacked runs, two leg days in a row, a long run the day after heavy squats),
  offers a better version if there is one, and still lets me do it my way.
- It pushes back hard only on sessions that matter for a goal: a 1RM test, a peak long run, the session right before a race,
  or a pattern of skipping the same lift. Even then it offers alternatives (move it, shorten it) rather than refusing.
- Tone: casual, short, no lecturing. Never blocks a change; "do it anyway" always works.

## Platform
- iPhone web app, installable to the home screen.
- Hosted: Next.js + TypeScript on Vercel, Postgres on Supabase, simple single-user login.
- AI: Claude models through OpenRouter (parse logs, ask follow-ups, generate plans). Default model: Sonnet 5.5.
- Strava / Coros integration: **deferred**. Runs are logged in chat for now.

## Training data
- Units: lbs.
- Lifts: maxes are true 1-rep maxes. Pull-ups are max strict bodyweight reps.
- Split (4 days): Chest+Tri / Back+Bi / Legs / Shoulders.
- Runs: 2 a week, 1 long + 1 quality (tempo or intervals).
- Run goal types: longest distance, race time, pace at a distance, weekly mileage.
- Weight: logged weekly, trend line plus a goal line. It does **not** change the plan.

## Goals
- Calendar quarters (Q1 = Jan–Mar 2027). The rest of Dec 2026 is a ramp-in block.
- Goals are set by typing or speaking ("Q1: bench 235, run a half under 1:45").
- Goals can be edited mid-quarter ("I'm 3 weeks into Q1, hurt my shoulder, drop bench to 225"
  or "add a goal: 10 pull-ups by end of Q1"). The old goal is kept in history with the reason,
  and the remaining weeks are replanned from the current week.

## Planning and adjusting
- The AI builds the weekly plan.
- Hard guardrails enforced in code (a plan that breaks them is rejected and regenerated):
  e.g. max +10 lb/week on bench, long run grows at most ~10–15%/week, deload weeks respected.
- Weeks run Sunday to Saturday. Replans every Saturday night, and whenever I ask in chat.
- Rolling 3-week window: this week and the next 2 are always planned, so I can lighten a heavy week before it arrives.
  The later weeks are projections. Each Saturday the coach re-checks them against what I logged, keeping my own chat edits unless a review or guardrail forces a change.
- Time off: mark weeks ahead ("away Dec 22–28"). The plan adds a deload week every 4–5 weeks.
- Failed lift (did the session, missed the reps): repeat the weight next week.
  Two fails in a row → drop 5–10% and build back up.
- Skipped session or week: no cramming. The remaining progression is recalculated to still reach the goal.
  If the jumps would break the guardrails, the goal is marked **at risk** and I choose:
  extend it, lower it, or accept a steeper plan (still within the guardrails).

## UI
- Dark, minimal, large numbers.
