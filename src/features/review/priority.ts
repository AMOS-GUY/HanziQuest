/**
 * Review queue priority and review analytics rules (V3 workstream A). Pure functions over the
 * schedule and mastery the replay already keeps: nothing here changes intervals, ease, mastery
 * or XP, so the replay stays the single scheduler (D-020) and every learner's schedule is
 * unchanged. They only decide which due characters come first in a round, and how the review
 * dashboard describes the queue.
 */

const DAY = 24 * 60 * 60 * 1000;

/** Lapses (forgotten after being learned) at which a character counts as a repeated mistake. */
export const REPEATED_MISTAKE_LAPSES = 3;

export interface DueFacts {
  characterId: string;
  dueAt: Date;
  /** Interval in force, in days (0 while relearning). */
  intervalDays: number;
  lapses: number;
  independentAttempts: number;
  independentSuccesses: number;
  lastTechniqueOk: boolean | null;
}

export function isRepeatedMistake(f: Pick<DueFacts, "lapses">): boolean {
  return f.lapses >= REPEATED_MISTAKE_LAPSES;
}

/**
 * How urgent a due review is. Higher first.
 *  - Overdue relative to its interval: a 1-day card 2 days late is at more risk of being
 *    forgotten than a 30-day card 2 days late. Capped so a long break doesn't swamp the rest.
 *  - Weak recall (low success rate) and repeated mistakes come sooner, while the learner is
 *    fresh at the start of the round.
 *  - A technique fault on the last recall adds a little.
 * Deterministic: ties are broken by the caller (due time, then id).
 */
export function reviewPriority(f: DueFacts, now: Date): number {
  const overdueDays = Math.max(0, (now.getTime() - f.dueAt.getTime()) / DAY);
  const overdue = Math.min(3, overdueDays / Math.max(1, f.intervalDays));
  const rate = f.independentAttempts > 0 ? f.independentSuccesses / f.independentAttempts : 1;
  return (
    overdue +
    (1 - rate) +
    (isRepeatedMistake(f) ? 0.5 : 0) +
    (f.lastTechniqueOk === false ? 0.25 : 0)
  );
}

export function sortByPriority<T extends DueFacts>(items: readonly T[], now: Date): T[] {
  return items
    .map((item) => ({ item, p: reviewPriority(item, now) }))
    .sort(
      (a, b) =>
        b.p - a.p ||
        a.item.dueAt.getTime() - b.item.dueAt.getTime() ||
        (a.item.characterId < b.item.characterId ? -1 : 1),
    )
    .map((x) => x.item);
}
