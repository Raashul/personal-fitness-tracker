// One body component per Proposal type. Presentational only; the card wraps them with actions.
import type { GoalDraft, GoalUnit, PlannedItem, PlannedSessionDraft, Proposal } from "@/domain/types";
import { formatDay, formatGoalValue, formatNumber, formatRecord, formatShortDate } from "../format";
import { AlertIcon, ArrowRightIcon } from "../icons";
import { LoggedItems, PlannedItems } from "../session-items";

type P<T extends Proposal["type"]> = Extract<Proposal, { type: T }>;

export interface GoalSummary {
  label: string;
  target: number;
  unit: GoalUnit;
}

export interface ProposalLookups {
  /** Planned items by planned-session id, for highlighting shortfalls in a session log. */
  plannedById: Record<string, PlannedItem[]>;
  /** Existing goals by id, for showing old → new on goal changes. */
  goalsById: Record<string, GoalSummary>;
}

export const PROPOSAL_TITLE: Record<Proposal["type"], string> = {
  log_session: "Session log",
  log_weight: "Weight",
  change_week: "Week change",
  change_goals: "Goal change",
  set_records: "Current bests",
  set_time_off: "Time off",
  update_split: "Weekly split",
  replan: "Replan",
};

export const PROPOSAL_ACTION: Record<Proposal["type"], string> = {
  log_session: "Save",
  log_weight: "Save",
  change_week: "Apply",
  change_goals: "Apply",
  set_records: "Save",
  set_time_off: "Save",
  update_split: "Apply",
  replan: "Replan",
};

export function ProposalBody({ proposal, lookups }: { proposal: Proposal; lookups: ProposalLookups }) {
  switch (proposal.type) {
    case "log_session":
      return <LogSessionBody p={proposal} lookups={lookups} />;
    case "log_weight":
      return <LogWeightBody p={proposal} />;
    case "change_week":
      return <ChangeWeekBody p={proposal} />;
    case "change_goals":
      return <ChangeGoalsBody p={proposal} lookups={lookups} />;
    case "set_records":
      return <SetRecordsBody p={proposal} />;
    case "set_time_off":
      return <TimeOffBody p={proposal} />;
    case "update_split":
      return <SplitBody p={proposal} />;
    case "replan":
      return <ReplanBody p={proposal} />;
  }
}

function LogSessionBody({ p, lookups }: { p: P<"log_session">; lookups: ProposalLookups }) {
  const { log } = p;
  const planned = log.plannedSessionId ? (lookups.plannedById[log.plannedSessionId] ?? null) : null;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-2">
        <p className="font-display text-lg font-semibold">{log.title}</p>
        <p className="text-sm text-muted">{formatDay(log.date)}</p>
      </div>
      <LoggedItems items={log.items} planned={planned} />
      {log.notes ? <p className="text-sm text-muted">“{log.notes}”</p> : null}
    </div>
  );
}

function LogWeightBody({ p }: { p: P<"log_weight"> }) {
  return (
    <div className="flex items-baseline justify-between">
      <p className="num text-4xl font-semibold">
        {formatNumber(p.entry.weightLb, 1)}
        <span className="ml-1 text-base font-normal text-muted">lb</span>
      </p>
      <p className="text-sm text-muted">{formatDay(p.entry.date)}</p>
    </div>
  );
}

function SessionSummary({ session, tone }: { session: PlannedSessionDraft | null; tone: "before" | "after" }) {
  if (!session || session.kind === "rest") {
    return <p className={tone === "before" ? "text-sm text-label" : "text-sm font-medium text-ink"}>Rest</p>;
  }
  return (
    <div className={`flex flex-col gap-1 ${tone === "before" ? "opacity-60" : ""}`}>
      <p className={`text-sm font-medium ${tone === "before" ? "text-muted line-through" : "text-accent"}`}>
        {session.title}
      </p>
      {tone === "after" ? <PlannedItems items={session.items} dense /> : null}
    </div>
  );
}

function ChangeWeekBody({ p }: { p: P<"change_week"> }) {
  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col divide-y divide-line">
        {p.changes.map((c) => (
          <li key={c.date} className="flex flex-col gap-2 py-2.5 first:pt-0 last:pb-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-label">{formatDay(c.date)}</p>
            <div className="grid grid-cols-[1fr_auto_1.4fr] items-start gap-2">
              <SessionSummary session={c.before} tone="before" />
              <ArrowRightIcon width={16} height={16} className="mt-0.5 text-label" />
              <SessionSummary session={c.after} tone="after" />
            </div>
          </li>
        ))}
      </ul>
      {p.concern ? <Concern text={p.concern} /> : null}
    </div>
  );
}

export function Concern({ text }: { text: string }) {
  return (
    <p className="flex gap-2 rounded-xl border border-warn-line bg-warn-surface p-3 text-sm text-warn">
      <AlertIcon width={18} height={18} className="mt-px shrink-0" />
      <span>{text}</span>
    </p>
  );
}

function goalValue(g: Pick<GoalDraft, "target" | "unit">): string {
  return formatGoalValue(g.target, g.unit);
}

function ChangeGoalsBody({ p, lookups }: { p: P<"change_goals">; lookups: ProposalLookups }) {
  return (
    <ul className="flex flex-col divide-y divide-line">
      {p.changes.map((c, i) => {
        const old = c.goalId ? lookups.goalsById[c.goalId] : undefined;
        const label = c.goal?.label ?? old?.label ?? "Goal";
        return (
          <li key={i} className="flex flex-col gap-1 py-2.5 first:pt-0 last:pb-0">
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-sm text-muted">
                {c.op === "add" ? "New · " : c.op === "drop" ? "Drop · " : ""}
                {label}
                {c.goal ? <span className="text-label"> · {c.goal.quarter.slice(5)}</span> : null}
              </p>
              <p className="num text-right text-lg font-semibold">
                {old && c.op !== "add" ? (
                  <span className={c.op === "drop" ? "text-muted line-through" : "text-muted"}>{goalValue(old)}</span>
                ) : null}
                {old && c.goal && c.op === "update" ? <span className="px-1.5 text-label">→</span> : null}
                {c.goal && c.op !== "drop" ? <span className="text-accent">{goalValue(c.goal)}</span> : null}
              </p>
            </div>
            {c.reason ? <p className="text-sm text-label">“{c.reason}”</p> : null}
          </li>
        );
      })}
    </ul>
  );
}

function SetRecordsBody({ p }: { p: P<"set_records"> }) {
  return (
    <ul className="grid grid-cols-2 gap-2">
      {p.records.map((r, i) => {
        const { label, value } = formatRecord(r.metric, r.value);
        return (
          <li key={i} className="rounded-xl border border-line p-3">
            <p className="text-xs text-label">{label}</p>
            <p className="num text-xl font-semibold">{value}</p>
            {r.source === "estimated" ? <p className="text-[11px] text-label">estimated</p> : null}
          </li>
        );
      })}
    </ul>
  );
}

function TimeOffBody({ p }: { p: P<"set_time_off"> }) {
  return (
    <ul className="flex flex-col gap-2">
      {p.entries.map((e, i) => (
        <li key={i} className="flex items-baseline justify-between gap-3">
          <p className="num text-lg font-semibold">
            {formatShortDate(e.start)}
            {e.end !== e.start ? ` – ${formatShortDate(e.end)}` : ""}
          </p>
          <p className="text-right text-sm text-muted">
            <span className="capitalize">{e.kind}</span>
            {e.note ? ` · ${e.note}` : ""}
          </p>
        </li>
      ))}
    </ul>
  );
}

const WEEKDAY = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function SplitBody({ p }: { p: P<"update_split"> }) {
  const days = [...p.split].sort((a, b) => (a.weekday % 7) - (b.weekday % 7));
  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col gap-1">
        {days.map((d) => (
          <li key={d.weekday} className="flex justify-between text-sm">
            <span className="text-label">{WEEKDAY[d.weekday - 1]}</span>
            <span className={d.kind === "rest" ? "text-muted" : "text-ink"}>{d.title}</span>
          </li>
        ))}
      </ul>
      {p.reason ? <p className="text-sm text-label">“{p.reason}”</p> : null}
    </div>
  );
}

function ReplanBody({ p }: { p: P<"replan"> }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="font-display text-lg font-semibold">Week of {formatShortDate(p.weekStart)}</p>
      {p.reason ? <p className="text-sm text-muted">{p.reason}</p> : null}
    </div>
  );
}
