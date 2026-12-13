import Link from "next/link";
import type { IsoDate, PlannedSession } from "@/domain/types";
import { dayStatus } from "./format";
import { StarIcon } from "./icons";
import { PlannedItems } from "./session-items";
import { Card, SectionLabel, StatusBadge } from "./ui";

/** Compact "Today's plan" card at the top of the chat. */
export function TodayCard({
  session,
  today,
  hasPlan,
}: {
  session: PlannedSession | null;
  today: IsoDate;
  hasPlan: boolean;
}) {
  if (!hasPlan) {
    return (
      <Card>
        <SectionLabel>Today’s plan</SectionLabel>
        <p className="mt-2 text-sm text-muted">No plan yet. Tell the coach your goals below.</p>
      </Card>
    );
  }
  if (!session || session.kind === "rest") {
    return (
      <Card>
        <div className="flex items-center justify-between">
          <SectionLabel>Today’s plan</SectionLabel>
          <Link href="/week" className="text-xs text-label underline-offset-4 hover:underline">
            Week
          </Link>
        </div>
        <p className="mt-2 font-display text-xl font-semibold">{session?.title ?? "Rest"}</p>
        {session?.note ? <p className="mt-1 text-sm text-muted">{session.note}</p> : null}
      </Card>
    );
  }
  const status = dayStatus({
    status: session.status,
    kind: session.kind,
    date: session.date,
    today,
    hasShortfall: false,
  });
  return (
    <Card tone={status === "done" ? "accent" : "default"}>
      <div className="flex items-center justify-between gap-2">
        <SectionLabel>Today’s plan</SectionLabel>
        <StatusBadge status={status} />
      </div>
      <p className="mt-2 flex items-center gap-1.5 font-display text-xl font-semibold">
        {session.title}
        {session.critical ? (
          <StarIcon width={16} height={16} className="text-accent" aria-label="Key session" role="img" aria-hidden={false} />
        ) : null}
      </p>
      <div className="mt-3">
        <PlannedItems items={session.items} dense />
      </div>
      {session.note ? <p className="mt-3 text-sm text-muted">{session.note}</p> : null}
    </Card>
  );
}
