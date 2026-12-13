// Small accessible SVG line chart. No chart library; renders on the server.

export interface ChartPoint {
  label: string; // x-axis label, e.g. "Dec 14"
  value: number | null; // null = no data that week (gap)
}

const W = 360;
const H = 168;
const PAD = { top: 14, right: 14, bottom: 24, left: 40 };

export function LineChart({
  points,
  goal,
  goalLabel = "Goal",
  format,
  ariaLabel,
}: {
  points: ChartPoint[];
  goal?: number | null;
  goalLabel?: string;
  format: (v: number) => string;
  ariaLabel: string;
}) {
  const values = points.flatMap((p) => (p.value === null ? [] : [p.value]));
  if (values.length === 0) {
    return (
      <div
        role="img"
        aria-label={`${ariaLabel}: no data yet`}
        className="flex h-[168px] items-center justify-center rounded-xl border border-dashed border-line text-sm text-label"
      >
        No data yet. Log it in Chat.
      </div>
    );
  }

  const domainValues = goal != null ? [...values, goal] : values;
  let lo = Math.min(...domainValues);
  let hi = Math.max(...domainValues);
  if (lo === hi) {
    lo -= Math.max(1, Math.abs(lo) * 0.05);
    hi += Math.max(1, Math.abs(hi) * 0.05);
  }
  const pad = (hi - lo) * 0.12;
  lo -= pad;
  hi += pad;

  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (points.length === 1 ? innerW / 2 : (i / (points.length - 1)) * innerW);
  const y = (v: number) => PAD.top + (1 - (v - lo) / (hi - lo)) * innerH;

  const plotted = points.flatMap((p, i) => (p.value === null ? [] : [{ i, v: p.value }]));
  const path = plotted.map((p, k) => `${k === 0 ? "M" : "L"}${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ");
  const last = plotted[plotted.length - 1];
  const ticks = [hi - pad, (hi + lo) / 2, lo + pad];
  const xLabels = [0, Math.floor((points.length - 1) / 2), points.length - 1].filter(
    (v, i, a) => a.indexOf(v) === i,
  );

  const summary =
    `${ariaLabel}. Latest ${format(last.v)}` +
    (goal != null ? `, goal ${format(goal)}` : "") +
    `. ${plotted.length} of ${points.length} weeks with data.`;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={summary} className="h-auto w-full overflow-visible">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} stroke="var(--color-line)" strokeWidth={1} />
          <text x={PAD.left - 8} y={y(t)} dy="0.35em" textAnchor="end" fontSize={10} fill="var(--color-label)">
            {format(t)}
          </text>
        </g>
      ))}
      {goal != null ? (
        <g>
          <line
            x1={PAD.left}
            x2={W - PAD.right}
            y1={y(goal)}
            y2={y(goal)}
            stroke="var(--color-accent)"
            strokeWidth={1.25}
            strokeDasharray="5 4"
            opacity={0.8}
          />
          <text
            x={W - PAD.right}
            y={y(goal) - 5}
            textAnchor="end"
            fontSize={10}
            fontWeight={600}
            fill="var(--color-accent)"
          >
            {goalLabel} {format(goal)}
          </text>
        </g>
      ) : null}
      <path d={path} fill="none" stroke="var(--color-ink)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      {plotted.map((p) => (
        <circle key={p.i} cx={x(p.i)} cy={y(p.v)} r={p === last ? 4 : 2.5} fill={p === last ? "var(--color-accent)" : "var(--color-ink)"} />
      ))}
      {xLabels.map((i) => (
        <text
          key={i}
          x={x(i)}
          y={H - 6}
          textAnchor={i === 0 ? "start" : i === points.length - 1 ? "end" : "middle"}
          fontSize={10}
          fill="var(--color-label)"
        >
          {points[i].label}
        </text>
      ))}
    </svg>
  );
}
