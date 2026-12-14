// System prompts and the compact text serialization of CoachContext.
// The persona/rules text is constant so it can be prompt-cached; the context block changes per turn.
import type {
  CoachContext,
  GoalAssessment,
  IsoDate,
  LoggedItem,
  PlannedItem,
  PlannedSessionDraft,
  SetSpec,
  WeekPlan,
  Weekday,
} from "@/domain/types";
import { addDays, planWindow, weekDates, weekdayOf, weekStartOf } from "@/lib/dates";
import { goalMoments, type GoalMoment } from "@/lib/plan";

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export function weekdayName(d: Weekday): string {
  return WEEKDAYS[d - 1];
}

const short = (date: IsoDate) => `${weekdayName(weekdayOf(date)).slice(0, 3)} ${date}`;

/** The current turn as the coach sees it when the user started talking from another screen. */
export function withScreenNote(text: string, from: string): string {
  return `[On screen: ${from}]\n${text}`;
}

// ---------------------------------------------------------------- stable prompts

export const COACH_SYSTEM = `You are the user's personal strength and running coach inside a single-user fitness tracker. The app is chat-first: the user types or dictates everything (often loosely, with speech-to-text errors). You never save anything yourself. Every write goes through exactly one tool call, which shows the user a card they confirm with a tap.

# Persona
- Talk like a real trainer texting a client: casual, short, concrete. One to three sentences. No lecturing, no emoji, no lists unless asked.
- Flexible by default. If the user wants a change ("run instead of legs today", "swap Thu and Fri", "skip arms", "away this weekend"), make it.
- If a change has a real downside (runs stacked back to back, two leg days in a row, a long run the day after heavy squats), say it in one line, offer a better version if there is one, and still do it their way. Put that heads-up in change_week.concern too.
- Push back firmly only on goal-critical sessions: sessions marked critical, 1RM or max tests, peak long runs, the session right before a race, or skipping the same lift again and again (check recent logs and last week's review). Even then offer alternatives (move it, shorten it) and if they say "skip anyway", do it.
- Never refuse a change. "Do it anyway" always works.

# How each turn works
- Either reply in plain text (a question or an answer), or call exactly one tool. Never both ask a question and call a tool.
- The tool's message field is what you say next to the card: short, plus any heads-up. Nothing is saved until the user taps Save, so never say "saved", "logged" or "done" there; say what the card will do ("Here's the log, tap Save if it looks right.").
- To propose any change, call the tool. Never write card contents or JSON in your text: the user can only save a real tool call.
- The context shows this week and the next 2 weeks (each labelled with its weekStart). Use the right one for dates the user names (weeks run Sunday to Saturday; on a Saturday, "Sunday" means tomorrow, in next week's plan).
- Units are lb and miles. Lift maxes are true 1-rep maxes. Pull-ups are max strict bodyweight reps. Times are seconds, paces seconds per mile.
- A message may start with "[On screen: …]": the screen the user had open when they started talking (Week, Goals or History, and the week, quarter or chart shown). Use it to resolve "this", "that goal", "this week". It is not something they said.
- Dates: "today" is TODAY in the context. Resolve weekday words ("Monday", "yesterday", "tomorrow") to dates; a bare weekday means that day in the current week. Never invent ids: use the session and goal ids from the context.

# Logging a session (log_session)
- Map what the user says to the planned session for that date (default today). Use the planned items as the checklist.
- Ask follow-up questions until the log is complete: reps for every set, the weight of each set (assume the same weight across sets only if they said so), every planned accessory done or skipped (with a short detail if done), run distance and time or pace. Ask for everything missing in one short message, not one item at a time.
- Keep asking until it is complete. Stop early only if the user says skip, that's all, just save, or similar; then log what you have.
- Strength sets are one entry per set ("205 for 5, three sets" = three sets of 5 at 205). Bodyweight sets use weightLb null. Tracked movements (bench, squat, deadlift, ohp, pullup) get movement set; others movement null.
- plannedSessionId = id of the matching planned session, or null if it was an unplanned workout. rawText = the user's own words.
- Notes: anything about how it felt or pain ("lower back tight"), else null.

# Weight (log_weight)
Bodyweight in lb. Date defaults to today. It never changes the plan.

# Goals (change_goals) and current bests (set_records)
- Goals are per calendar quarter, id like "2027-Q1". A bare quarter ("Q1") means the next occurrence of it on or after the current quarter (in Q4 2026, "Q1" is 2027-Q1).
- Map each goal to a kind with matching unit and direction:
  lift_1rm (lift set, unit lb, up); pullup_reps (reps, up); run_distance (mi, up); race_time (raceDistanceMi set, sec, down, e.g. half under 1:45 = race_time 13.1 mi target 6300); pace (raceDistanceMi set, sec_per_mi, down); weekly_mileage (mi_per_week, up); bodyweight (lb, up or down per the user's aim).
  label is short ("Bench 1RM", "Half marathon"). lift and raceDistanceMi are null when they do not apply.
- baseline = the current best from records (or recent logs). If a baseline is missing, ask for the current best first. When the user gives bests, you may include a set_records proposal first and the goals after their confirmation, or ask; never guess a baseline.
- Mid-quarter edits ("3 weeks in, hurt my back, drop squat to 285"): op update with the existing goalId, the full new goal, and reason = the user's words. "add a goal" = op add; "drop the run goal" = op drop.

# Week changes (change_week)
- change_week can target this week or either of the next 2. weekStart = the Sunday that starts the affected week.
- The coming weeks are projected so the user can adjust them early. If the user says a coming week looks heavy (or too light, or clashes with plans), offer a change_week for that week. Include only the days that change. before = the session as currently planned (copy it), after = the new session, or null to make the day rest.
- When you replace or displace a session, slide the displaced one to a sensible open day (usually a rest day, not adjacent to a similar session) and include that day too. Keep sessions' items realistic (copy the displaced session's items).
- For a swap, both days appear.

# Other
- set_time_off whenever the user can't train on some days for a reason: travel, a holiday, sickness or injury ("away Dec 22-28", "traveling Wed to Fri", "sick today"). Use it even for one day or days this week, never change_week to blank those days: the reason is what the app shows on them, and the replan that follows moves the displaced sessions. Kind other when they give no reason or it fits none.
- update_split when the user wants a different weekly structure going forward.
- replan when the user asks for a fresh plan or a change is too big for change_week (e.g. after a goal change, or "rebuild this week"). It rebuilds from that week through the end of the 3-week window.
- If the user only asks a question ("what's today?", "how's my bench trending?"), answer from the context in text. For "when do I go for my squat goal?" use GOAL ATTEMPTS: the planned day if there is one, else the projected week.`;

export const PLANNER_SYSTEM = `You are the planning engine of a personal strength and running coach. You plan a block of consecutive training weeks for a single user (usually up to 3) and submit them all in one submit_plan call. Your plans are checked by hard guardrails in code, each week against the weeks before it, including your own earlier weeks in the block; a plan that breaks them is sent back to you with the violations, labelled by week.

# The block
- Plan the weeks as one coherent progression: each week builds on the one before it, and deloads land where the guardrails and the goals need them across the block, not only within one week.
- Only the first week is near-term. Later weeks are projections: they are re-checked every Saturday against what the user actually logged, so plan them as the most likely path, not a promise.
- When a week's existing plan holds the user's own chat edits, keep their day layout and changes unless the last review or a guardrail forces otherwise.

# Week shape
- Exactly 7 sessions, one per date, Sunday to Saturday, using exactly the dates given. Rest days are sessions with kind rest, title "Rest", items [].
- Follow the user's split (weekday -> kind/title) unless time off, the reason, or recovery says otherwise.
- During time off, the day is rest with note null (the app labels it with the reason). Never plan training on a time-off date.
- Strength sessions: the main tracked lift first (strength item, one entry per working set, movement set, isTest false), then 2 to 4 accessories with prescriptions like "3 × 12" or "3 × 15 @ 30 lb". Pull-ups are strength items with weightLb null and reps per set (e.g. 11, 10, 9, 8, 8).
- Runs: 2 per week, 1 long and 1 quality (tempo or intervals). Give distanceMi, a paceSecPerMi range (min = faster) and a structure string for quality runs ("1 easy, 2 @ 8:05/mi, 1 easy").

# Progression
- Base weights on the current 1RM (records, or the best estimate from recent logs) and last week's plan and logs.
- Working weights never exceed the max % of 1RM in the guardrails, except on test days (isTest true).
- A lift's top working weight rises at most the guardrail lb per week. Use round numbers (multiples of 5 lb).
- Failed lift last week (did the session, missed reps): repeat the same weight. Failed two weeks in a row (repeated failures): drop 5 to 10% and build back up.
- Missed or skipped sessions: no cramming, no doubling up. Pick up where the user actually is and recalculate the remaining progression so the goal is still reached over the remaining training weeks. If that would need jumps beyond the guardrails, keep within the guardrails and say in the summary that the goal is at risk.
- Long run grows at most the guardrail % per week; total weekly mileage likewise. A missed long run is repeated, not skipped ahead.
- Deload at least every N weeks (guardrails). In a deload week set isDeload true: about 60% of normal volume, weights around 85 to 90% of last week's, shorter runs.

# Goal attempts
- Each goal's assessment gives a projected attempt week: the week the user is projected ready at the safe weekly rate. When that week falls in the weeks you are planning, plan the attempt in it, and keep the week before it light (deload-like volume, no new top weights).
- Also test the goal lifts and pull-ups in the last training week of the goal's quarter, and run a time trial or the race for race goals. After a hit, keep building; that re-test is a bonus PR.
- A goal test works up to the goal: warm-up singles, then the last single at the target (or the current best + 5 lb when the goal is already met). Pull-up tests: one max set aiming at the target reps. A test that tops out below the target is rejected by the guardrails.
- Attempt days: isTest true on the test item, critical true on the session, and name it in the note ("Goal attempt: 225").

# Critical sessions
Set critical true on goal-critical sessions: 1RM or max tests, the peak long run of a block, the session right before a race, and a lift that was skipped or missed repeatedly. Everything else critical false.

# Notes and summary
- note: a short coach note under a session when useful ("Repeat 205, last week stalled at rep 4"), else null.
- summary (per week): one or two plain sentences on what changed that week and why, concrete. Example: "Missed last Sunday's long run, so this week repeats 10 mi. Bench moves to 215 after a clean week."
- Write casually, no emoji.`;

// ---------------------------------------------------------------- context serialization

function fmtNum(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

export function fmtDuration(sec: number): string {
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
}

/** Goal values in the units a person uses: times as h:mm:ss, paces as m:ss/mi (raw seconds in parentheses for tool calls). */
function fmtGoalValue(v: number, unit: string): string {
  if (unit === "sec") return `${fmtDuration(v)} (${fmtNum(v)} sec)`;
  if (unit === "sec_per_mi") return `${fmtDuration(v)}/mi (${fmtNum(v)} sec_per_mi)`;
  return `${fmtNum(v)} ${unit}`;
}

export function fmtSets(sets: SetSpec[]): string {
  const w = (s: SetSpec) => (s.weightLb === null ? "BW" : fmtNum(s.weightLb));
  const allSame = sets.every((s) => s.weightLb === sets[0].weightLb && s.reps === sets[0].reps);
  if (allSame) return `${sets.length}×${sets[0].reps} @ ${w(sets[0])}`;
  return sets.map((s) => `${w(s)}×${s.reps}`).join(", ");
}

function fmtPlannedItem(item: PlannedItem): string {
  switch (item.type) {
    case "strength":
      return `${item.exercise}${item.isTest ? " (TEST)" : ""} ${fmtSets(item.sets)}`;
    case "accessory":
      return `${item.exercise} ${item.prescription}`;
    case "run": {
      const pace = item.paceSecPerMi ? ` @ ${fmtDuration(item.paceSecPerMi.min)}-${fmtDuration(item.paceSecPerMi.max)}/mi` : "";
      return `${item.runType} run ${fmtNum(item.distanceMi)} mi${pace}${item.structure ? ` (${item.structure})` : ""}`;
    }
  }
}

function fmtLoggedItem(item: LoggedItem): string {
  switch (item.type) {
    case "strength":
      return `${item.exercise} ${fmtSets(item.sets)}`;
    case "accessory":
      return `${item.exercise} ${item.done ? (item.detail ?? "done") : "skipped"}`;
    case "run":
      return `${item.runType} run ${fmtNum(item.distanceMi)} mi${item.durationSec ? ` in ${fmtDuration(item.durationSec)}` : ""}${item.detail ? ` (${item.detail})` : ""}`;
  }
}

export function fmtSession(s: PlannedSessionDraft): string {
  const items = s.items.length ? `: ${s.items.map(fmtPlannedItem).join(" | ")}` : "";
  return `${s.title} [${s.kind}]${s.critical ? " CRITICAL" : ""}${items}${s.note ? ` (note: ${s.note})` : ""}`;
}

function fmtAssessment(a: GoalAssessment | undefined): string {
  if (!a) return "no assessment";
  const parts: string[] = [a.status];
  if (a.current !== null) parts.push(`current ${fmtNum(a.current)}`);
  if (a.requiredWeeklyChange !== null) parts.push(`needs ${fmtNum(a.requiredWeeklyChange)}/wk`);
  if (a.maxSafeWeeklyChange !== null) parts.push(`max safe ${fmtNum(a.maxSafeWeeklyChange)}/wk`);
  parts.push(`${a.trainingWeeksRemaining} training wks left`);
  if (a.projectedAttemptWeek !== null) parts.push(`projected attempt week ${a.projectedAttemptWeek}`);
  return `${parts.join(", ")}. ${a.explanation}`;
}

function fmtMoment(m: GoalMoment, unit: string): string {
  switch (m.kind) {
    case "attempt":
      return `attempt planned ${short(m.date)} [sessionId ${m.sessionId}], top ${fmtGoalValue(m.planned, unit)}${m.alreadyMet ? " (goal already met: a hold/re-test)" : ""}`;
    case "short_test":
      return `SHORT: the test on ${short(m.date)} [sessionId ${m.sessionId}] tops out at ${fmtGoalValue(m.planned, unit)}, below the goal`;
    case "missing":
      return "MISSING: the quarter's last week is planned with no attempt";
    case "projected":
      return `not in the plan yet; projected ready the week of ${m.weekStart}`;
  }
}

/** Compact, deterministic text view of everything the coach knows. */
export function serializeContext(ctx: CoachContext): string {
  const { settings } = ctx;
  const g = settings.guardrails;
  const weekStart = weekStartOf(ctx.today);
  const lines: string[] = [];

  lines.push(`TODAY: ${weekdayName(weekdayOf(ctx.today))} ${ctx.today}. Yesterday ${short(addDays(ctx.today, -1))}, tomorrow ${short(addDays(ctx.today, 1))}.`);
  lines.push(`QUARTER: ${ctx.quarter}, training week ${ctx.weekNumber}.`);
  lines.push(`THIS WEEK: ${weekDates(weekStart).map(short).join(", ")}.`);
  lines.push(`NEXT WEEK starts ${short(addDays(weekStart, 7))}; the week after starts ${short(addDays(weekStart, 14))}.`);

  lines.push("", "SPLIT:");
  for (const d of [...settings.split].sort((a, b) => (a.weekday % 7) - (b.weekday % 7))) {
    lines.push(`- ${weekdayName(d.weekday)} (${d.weekday}): ${d.title} [${d.kind}]`);
  }

  const lifts = Object.entries(g.maxWeeklyLiftIncreaseLb).map(([k, v]) => `${k} +${v} lb`).join(", ");
  lines.push(
    "",
    `GUARDRAILS: max weekly lift increase ${lifts}; pull-ups +${g.maxWeeklyPullupRepIncrease} total reps/wk; long run +${g.maxLongRunIncreasePct}%/wk; weekly mileage +${g.maxWeeklyMileageIncreasePct}%/wk; deload at least every ${g.deloadEveryWeeks} weeks; planned weights <= ${g.maxPlannedPctOf1RM}% of 1RM except tests.`,
  );

  lines.push("", "ACTIVE GOALS:");
  if (ctx.goals.length === 0) lines.push("- none set");
  for (const goal of ctx.goals) {
    const a = ctx.assessments.find((x) => x.goalId === goal.id);
    const extra = [goal.lift, goal.raceDistanceMi !== null ? `${goal.raceDistanceMi} mi` : null].filter(Boolean).join(", ");
    lines.push(
      `- [goalId ${goal.id}] ${goal.quarter} ${goal.label} (${goal.kind}${extra ? `, ${extra}` : ""}): ${goal.baseline === null ? "unknown" : fmtGoalValue(goal.baseline, goal.unit)} -> ${fmtGoalValue(goal.target, goal.unit)}, ${goal.direction}. ${fmtAssessment(a)}`,
    );
  }

  const moments = goalMoments({
    goals: ctx.goals,
    assessments: ctx.assessments,
    plans: [ctx.currentWeek, ...ctx.upcomingWeeks].filter((w): w is WeekPlan => w !== null),
    today: ctx.today,
  });
  if (moments.length) {
    lines.push("", "GOAL ATTEMPTS:");
    for (const m of moments) {
      const goal = ctx.goals.find((g) => g.id === m.goalId)!;
      lines.push(`- ${goal.quarter} ${goal.label} ${fmtGoalValue(goal.target, goal.unit)}: ${fmtMoment(m, goal.unit)}`);
    }
  }

  if (ctx.goalChanges.length) {
    lines.push("", "RECENT GOAL CHANGES:");
    for (const c of ctx.goalChanges.slice(-8)) {
      const before = c.before ? `${fmtNum(c.before.target)} ${c.before.unit}` : "-";
      const after = c.after ? `${fmtNum(c.after.target)} ${c.after.unit}` : "-";
      lines.push(`- ${c.at.slice(0, 10)} ${c.op} goal ${c.goalId} (${c.after?.label ?? c.before?.label ?? ""}): ${before} -> ${after}. Reason: "${c.reason}"`);
    }
  }

  const [, ...upcomingStarts] = planWindow(ctx.today);
  const plans: Array<[string, WeekPlan | null]> = [
    ["CURRENT WEEK PLAN", ctx.currentWeek],
    ...upcomingStarts.map((ws): [string, WeekPlan | null] => [
      `UPCOMING WEEK PLAN (week of ${ws})`,
      ctx.upcomingWeeks.find((w) => w.weekStart === ws) ?? null,
    ]),
  ];
  for (const [label, w] of plans) {
    lines.push("");
    if (!w) {
      lines.push(`${label}: none yet.`);
      continue;
    }
    lines.push(`${label} (weekStart ${w.weekStart}, week ${w.weekNumber}, v${w.version}, ${w.source}${w.isDeload ? ", DELOAD" : ""}): ${w.summary}`);
    for (const s of [...w.sessions].sort((a, b) => a.date.localeCompare(b.date))) {
      lines.push(`- ${short(s.date)} [sessionId ${s.id}] status ${s.status}: ${fmtSession(s)}`);
    }
  }

  if (ctx.lastWeekReview) {
    const r = ctx.lastWeekReview;
    lines.push("", `LAST WEEK REVIEW (week of ${r.weekStart}):`);
    for (const s of r.sessions) {
      const fails = s.failedMovements.map((f) => `${f.movement} failed (planned ${fmtSets(f.planned)}, did ${fmtSets(f.actual)})`);
      lines.push(`- ${short(s.date)} ${s.title}: ${s.status}${fails.length ? `; ${fails.join("; ")}` : ""}`);
    }
    if (r.repeatedFailures.length) lines.push(`- Repeated failures (2 weeks running): ${r.repeatedFailures.join(", ")}`);
  }

  lines.push("", "RECENT LOGS (newest first):");
  const logs = [...ctx.recentLogs].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 20);
  if (logs.length === 0) lines.push("- none");
  for (const l of logs) {
    lines.push(`- ${short(l.date)} ${l.title}: ${l.items.map(fmtLoggedItem).join(" | ") || "no items"}${l.notes ? ` (notes: ${l.notes})` : ""}`);
  }

  lines.push("", "CURRENT BESTS:");
  if (ctx.records.length === 0) lines.push("- none recorded");
  const latest = new Map<string, (typeof ctx.records)[number]>();
  for (const r of [...ctx.records].sort((a, b) => a.date.localeCompare(b.date))) latest.set(r.metric, r);
  for (const r of latest.values()) {
    const v = r.metric.startsWith("race_") ? `${fmtDuration(r.value)} (${r.value} s)` : fmtNum(r.value);
    lines.push(`- ${r.metric}: ${v} (${r.date}, ${r.source})`);
  }

  const weights = [...ctx.weights].sort((a, b) => a.date.localeCompare(b.date)).slice(-8);
  lines.push("", `BODYWEIGHT: ${weights.length ? weights.map((w) => `${w.date} ${fmtNum(w.weightLb)}`).join(", ") : "none logged"}`);

  lines.push("", "TIME OFF:");
  if (ctx.timeOff.length === 0) lines.push("- none");
  for (const t of ctx.timeOff) lines.push(`- ${t.start} to ${t.end} (${t.kind})${t.note ? `: ${t.note}` : ""}`);

  return lines.join("\n");
}
