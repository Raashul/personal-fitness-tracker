import type { LoggedItem, PlannedItem } from "@/domain/types";
import { findShortfall, formatLoggedItem, formatNumber, formatPlannedItem } from "./format";

/** Planned targets, one row per item: "Bench press   205 × 5 × 3". */
export function PlannedItems({ items, dense = false }: { items: PlannedItem[]; dense?: boolean }) {
  if (items.length === 0) return null;
  return (
    <ul className={`flex flex-col ${dense ? "gap-1" : "gap-1.5"}`}>
      {items.map((item, i) => {
        const { label, detail } = formatPlannedItem(item);
        return (
          // Label and detail share a line when they fit; otherwise the detail wraps below, right-aligned.
          <li key={i} className="flex flex-wrap items-baseline gap-x-3 text-sm">
            <span className="text-muted">{label}</span>
            <span className="num ml-auto text-right text-ink">{detail}</span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Logged items with shortfalls highlighted orange. Strength sets are rendered set by set
 * so a short set ("205 × 5, 5, 4") stands out.
 */
export function LoggedItems({ items, planned }: { items: LoggedItem[]; planned: PlannedItem[] | null }) {
  return (
    <ul className="flex flex-col gap-2">
      {items.map((item, i) => {
        const shortfall = findShortfall(planned, item);
        return (
          <li key={i} className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate text-muted">{formatLoggedItem(item).label}</span>
            <span className="num shrink-0 text-right">
              {item.type === "strength" ? (
                <StrengthSets sets={item.sets} shortSets={shortfall?.shortSets ?? []} />
              ) : (
                <span className={item.type === "accessory" && !item.done ? "text-warn" : "text-ink"}>
                  {formatLoggedItem(item).detail}
                </span>
              )}
              {shortfall?.missingSets ? (
                <span className="ml-1.5 text-warn">
                  −{shortfall.missingSets} set{shortfall.missingSets > 1 ? "s" : ""}
                </span>
              ) : null}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function StrengthSets({ sets, shortSets }: { sets: { weightLb: number | null; reps: number }[]; shortSets: number[] }) {
  const out: React.ReactNode[] = [];
  sets.forEach((s, i) => {
    const prev = sets[i - 1];
    const newWeight = !prev || prev.weightLb !== s.weightLb;
    if (i > 0) out.push(<span key={`sep${i}`} className="text-label">{newWeight ? " / " : ", "}</span>);
    if (newWeight && s.weightLb !== null) out.push(<span key={`w${i}`}>{formatNumber(s.weightLb, 1)} × </span>);
    const short = shortSets.includes(i);
    out.push(
      <span key={`r${i}`} className={short ? "font-semibold text-warn" : undefined}>
        {s.reps}
        {short ? <span className="sr-only"> (short)</span> : null}
      </span>,
    );
  });
  return <span className="text-ink">{out}</span>;
}
