/**
 * Learner levels (sprint batch D). A level is only a view of the XP ledger total: it awards
 * nothing, so it can't be farmed beyond what the XP rules already allow, and changing the curve
 * needs no migration. Level n starts at 50 · n(n − 1)/2 XP: 0, 50, 150, 300, 500, …
 */
export const LEVEL_STEP_XP = 50;

/** XP needed to reach `level` (1-based). */
export function xpForLevel(level: number): number {
  const n = Math.max(1, Math.floor(level));
  return (LEVEL_STEP_XP * n * (n - 1)) / 2;
}

export interface LevelProgress {
  level: number;
  /** XP earned since this level started. */
  into: number;
  /** XP between this level and the next. */
  span: number;
}

export function levelForXp(totalXp: number): LevelProgress {
  const xp = Number.isFinite(totalXp) ? Math.max(0, Math.floor(totalXp)) : 0;
  // Solve 25·n(n−1) ≤ xp for the largest n, then correct for floating point.
  let level = Math.max(1, Math.floor((1 + Math.sqrt(1 + (8 * xp) / LEVEL_STEP_XP)) / 2));
  while (xpForLevel(level + 1) <= xp) level += 1;
  while (level > 1 && xpForLevel(level) > xp) level -= 1;
  const start = xpForLevel(level);
  return { level, into: xp - start, span: xpForLevel(level + 1) - start };
}
