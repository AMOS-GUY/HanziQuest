/**
 * Review dashboard data (V3 workstream A). Read-only: the queue as the scheduler left it, the
 * characters forgotten repeatedly, and what the learner's own review attempts show. Nothing here
 * writes schedules, mastery or XP.
 */
import type { PrismaClient } from "@/generated/prisma/client";
import { LEARNER_REVIEWABLE_CHARACTER } from "@/features/curriculum/visibility";
import { addDays, localDay } from "@/features/progress/calendar";
import { isSuccess } from "@/features/progress/mastery";
import { REPEATED_MISTAKE_LAPSES } from "./priority";

const DAY = 86_400_000;
export const REVIEW_STATS_DAYS = 30;
/** How far back the review streak looks; longer streaks show as "60+". */
export const STREAK_LOOKBACK_DAYS = 60;

/**
 * Consecutive days with at least one review, ending today, or yesterday if the learner hasn't
 * reviewed yet today (a streak isn't broken until the day is over). Pure.
 */
export function reviewStreak(days: ReadonlySet<string>, today: string): number {
  let day = days.has(today) ? today : addDays(today, -1);
  let streak = 0;
  while (days.has(day)) {
    streak += 1;
    day = addDays(day, -1);
  }
  return streak;
}

export interface ReviewAdviceInput {
  dueNow: number;
  overdueLong: number;
  repeatedMistakes: number;
  batchSize: number;
}

/** One deterministic suggestion for the review page. Pure. */
export function reviewAdvice(a: ReviewAdviceInput): string | null {
  if (a.dueNow === 0)
    return a.repeatedMistakes > 0
      ? "Nothing is due. Tracing a character you keep forgetting is a good use of a few minutes."
      : null;
  if (a.dueNow > a.batchSize * 3)
    return `You have a backlog. One round of ${a.batchSize} a day clears it steadily, and the most at-risk characters come first.`;
  if (a.overdueLong > 0)
    return "Some reviews are more than a day late. They come first in your next round.";
  return null;
}

export interface ReviewInsights {
  dueNow: number;
  /** Due more than a day ago. */
  overdueLong: number;
  scheduled: number;
  repeatedMistakes: { characterId: string; hanzi: string; lapses: number }[];
  lastDays: {
    days: number;
    reviews: number;
    remembered: number;
  };
  streak: number;
}

export async function getReviewInsights(
  prisma: PrismaClient,
  userId: string,
  timezone: string,
  now: Date = new Date(),
): Promise<ReviewInsights> {
  const reviewable = { userId, character: LEARNER_REVIEWABLE_CHARACTER };
  const streakSince = new Date(now.getTime() - STREAK_LOOKBACK_DAYS * DAY);
  const statsSince = new Date(now.getTime() - REVIEW_STATS_DAYS * DAY);
  const [dueNow, overdueLong, scheduled, mistakes, results] = await Promise.all([
    prisma.reviewSchedule.count({ where: { ...reviewable, dueAt: { lte: now } } }),
    prisma.reviewSchedule.count({
      where: { ...reviewable, dueAt: { lte: new Date(now.getTime() - DAY) } },
    }),
    prisma.reviewSchedule.count({ where: reviewable }),
    prisma.reviewSchedule.findMany({
      where: { ...reviewable, lapses: { gte: REPEATED_MISTAKE_LAPSES } },
      orderBy: [{ lapses: "desc" }, { dueAt: "asc" }],
      take: 8,
      select: { lapses: true, character: { select: { id: true, hanzi: true } } },
    }),
    prisma.attemptCharacterResult.findMany({
      where: {
        userId,
        mode: "INDEPENDENT",
        result: { not: "SKIPPED" },
        occurredAt: { gte: streakSince, lte: now },
        attempt: { session: { type: "REVIEW" } },
      },
      select: { result: true, occurredAt: true },
    }),
  ]);

  const days = new Set(results.map((r) => localDay(r.occurredAt, timezone)));
  const recent = results.filter((r) => r.occurredAt >= statsSince);
  return {
    dueNow,
    overdueLong,
    scheduled,
    repeatedMistakes: mistakes.map((m) => ({
      characterId: m.character.id,
      hanzi: m.character.hanzi,
      lapses: m.lapses,
    })),
    lastDays: {
      days: REVIEW_STATS_DAYS,
      reviews: recent.length,
      remembered: recent.filter((r) => isSuccess(r.result)).length,
    },
    streak: reviewStreak(days, localDay(now, timezone)),
  };
}
