import Link from "next/link";
import type { IsoDate } from "@/domain/types";
import type { WeekLoad } from "@/lib/plan";
import { formatNumber, formatVsUsual } from "../format";
import { Card, Chip } from "../ui";
import { DayRow, type DayRowData } from "./day-row";

export interface PlannedWeekView {
  /** "Replanned Sunday", "Updated in chat", … */
  sourceLabel: string;
  summary: string;
  isDeload: boolean;
  load: WeekLoad;
  vsUsual: number | null;
  heavy: boolean;
  days: DayRowData[];
}

export interface WeekView {
  weekStart: IsoDate;
  /** "This week", "Next week", else the date range. */
  label: string;
  /** "Dec 13 – 19"; shown under the label when the label is not the range itself. */
  range: string;
  /** Starts after the current week: the coach re-checks it before it begins. */
  projected: boolean;
  planned: PlannedWeekView | null;
}

export function WeekCard({ week }: { week: WeekView }) {
  const { planned } = week;
  const headingId = `week-${week.weekStart}`;
  return (
    <section aria-labelledby={headingId}>
      <Card className={week.projected || !planned ? "border-dashed" : ""}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id={headingId} className="font-display text-lg font-semibold leading-tight">
              {week.label}
            </h2>
            {week.label !== week.range ? <p className="text-xs text-muted">{week.range}</p> : null}
          </div>
          <div className="flex flex-wrap justify-end gap-1.5">
            {week.projected ? <Chip tone="muted" className="border-dashed">Projected</Chip> : null}
            {planned?.heavy ? <Chip tone="warn">Heavy</Chip> : null}
            {planned?.isDeload ? <Chip tone="muted">Deload</Chip> : null}
          </div>
        </div>

        {planned ? (
          <>
            <dl className="mt-3 grid grid-cols-4 gap-2">
              <Stat label="mi" value={formatNumber(planned.load.runMi, 1)} />
              <Stat label="long" value={formatNumber(planned.load.longRunMi, 1)} />
              <Stat label="lifts" value={String(planned.load.liftSessions)} />
              <Stat label="vs usual" value={formatVsUsual(planned.vsUsual)} warn={planned.heavy} />
            </dl>
            {planned.summary ? (
              <p className="mt-3 text-sm leading-relaxed text-ink">
                <span className="font-semibold text-accent">{planned.sourceLabel}:</span> {planned.summary}
              </p>
            ) : null}
            <ol className="mt-2">
              {planned.days.map((d) => (
                <DayRow key={d.session.id} {...d} />
              ))}
            </ol>
          </>
        ) : (
          <p className="mt-2 text-sm text-muted">
            Not planned yet.{" "}
            <Link href="/chat" className="font-medium text-accent underline-offset-4 hover:underline">
              Ask the coach to plan ahead
            </Link>
          </p>
        )}
      </Card>
    </section>
  );
}

function Stat({ label, value, warn = false }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col">
      <dt className="order-last text-[11px] font-semibold uppercase tracking-wider text-label">{label}</dt>
      <dd className={`num text-2xl font-semibold leading-tight ${warn ? "text-warn" : ""}`}>{value}</dd>
    </div>
  );
}
