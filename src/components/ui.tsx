// Presentational primitives shared by server and client components.
import type { ReactNode } from "react";
import { DAY_STATUS_LABEL, type DayStatus } from "./format";

export type Tone = "default" | "accent" | "warn";

const CARD_TONE: Record<Tone, string> = {
  default: "bg-surface border-line",
  accent: "bg-accent-surface border-accent-line",
  warn: "bg-warn-surface border-warn-line",
};

export function Card({
  children,
  tone = "default",
  className = "",
  as: As = "div",
}: {
  children: ReactNode;
  tone?: Tone;
  className?: string;
  as?: "div" | "section" | "article" | "li";
}) {
  return <As className={`rounded-2xl border p-4 ${CARD_TONE[tone]} ${className}`}>{children}</As>;
}

/** "goal" is the solid lime tag of a goal attempt day. */
export type ChipTone = Tone | "muted" | "goal";

const CHIP_TONE: Record<ChipTone, string> = {
  default: "border-line text-ink",
  muted: "border-line text-muted",
  accent: "border-accent-line bg-accent-surface text-accent",
  warn: "border-warn-line bg-warn-surface text-warn",
  goal: "border-accent bg-accent font-semibold text-on-accent",
};

export function Chip({
  children,
  tone = "default",
  className = "",
}: {
  children: ReactNode;
  tone?: ChipTone;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-medium ${CHIP_TONE[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

const STATUS_TONE: Record<DayStatus, Tone | "muted"> = {
  done: "accent",
  short: "warn",
  missed: "warn",
  skipped: "muted",
  today: "default",
  planned: "muted",
  rest: "muted",
};

export function StatusBadge({ status }: { status: DayStatus }) {
  return <Chip tone={STATUS_TONE[status]}>{DAY_STATUS_LABEL[status]}</Chip>;
}

export function SectionLabel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <h2 className={`text-[11px] font-semibold uppercase tracking-[0.12em] text-label ${className}`}>{children}</h2>
  );
}

export function ScreenHeader({
  eyebrow,
  title,
  right,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  right?: ReactNode;
}) {
  return (
    <header className="flex items-end justify-between gap-3 px-5 pb-4 pt-[calc(var(--safe-top)+20px)]">
      <div className="min-w-0">
        {eyebrow ? <p className="text-sm text-muted">{eyebrow}</p> : null}
        <h1 className="font-display text-3xl font-semibold tracking-tight">{title}</h1>
      </div>
      {right ? <div className="shrink-0 pb-1">{right}</div> : null}
    </header>
  );
}

export function ProgressBar({ value, tone = "accent", label }: { value: number; tone?: Tone; label: string }) {
  const pct = Math.round(Math.min(1, Math.max(0, value)) * 100);
  const fill = tone === "warn" ? "bg-warn" : tone === "accent" ? "bg-accent" : "bg-muted";
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      className="h-1.5 w-full overflow-hidden rounded-full bg-line"
    >
      <div className={`h-full rounded-full ${fill}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden className={`animate-pulse rounded-2xl bg-surface ${className}`} />;
}

/** Loading placeholder for a screen body: a few card-shaped blocks. */
export function ScreenSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-3 px-5" role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-24" />
      ))}
    </div>
  );
}
