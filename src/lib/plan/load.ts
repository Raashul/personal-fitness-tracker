import type { PlannedSessionDraft } from "@/domain/types";

/** A week's planned training volume, read off its sessions. */
export interface WeekLoad {
  runMi: number;
  longRunMi: number;
  liftSessions: number;
  /** Non-test sets of strength items; accessories don't count. */
  hardSets: number;
}

/** At or above this many percent over the usual load, a week is heavy. */
export const HEAVY_WEEK_PCT = 10;

export function weekLoad(sessions: PlannedSessionDraft[]): WeekLoad {
  const items = sessions.flatMap((s) => s.items);
  const runs = items.flatMap((i) => (i.type === "run" ? [i.distanceMi] : []));
  return {
    runMi: runs.reduce((a, b) => a + b, 0),
    longRunMi: Math.max(0, ...runs),
    liftSessions: sessions.filter((s) => s.kind === "strength").length,
    hardSets: items.reduce((n, i) => n + (i.type === "strength" && !i.isTest ? i.sets.length : 0), 0),
  };
}

const hasTraining = (w: WeekLoad) => w.runMi > 0 || w.hardSets > 0;

/**
 * Whole percent above (+) or below (−) the usual load: the mean of week/usual for run miles
 * and hard sets, where usual is the baseline weeks' mean. Baseline weeks with no training
 * (placeholder "Not planned" weeks) are left out so they don't drag the usual down, as is a
 * metric the baseline never had. Null for a week with no training or with no baseline.
 */
export function loadVsUsual(week: WeekLoad, baseline: WeekLoad[]): number | null {
  const usual = baseline.filter(hasTraining);
  if (!hasTraining(week) || usual.length === 0) return null;
  const mean = (k: "runMi" | "hardSets") => usual.reduce((n, w) => n + w[k], 0) / usual.length;
  const ratios = (["runMi", "hardSets"] as const).flatMap((k) => {
    const base = mean(k);
    return base > 0 ? [week[k] / base] : [];
  });
  if (ratios.length === 0) return null;
  const score = ratios.reduce((a, b) => a + b, 0) / ratios.length;
  return Math.round((score - 1) * 100);
}

export function isHeavyWeek(vsUsual: number | null): boolean {
  return vsUsual !== null && vsUsual >= HEAVY_WEEK_PCT;
}
