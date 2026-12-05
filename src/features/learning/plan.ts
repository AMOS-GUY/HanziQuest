/**
 * Today's plan and weekly challenges (V3 workstreams F and E). Deterministic rules over the
 * learner's own records: no invented durations, no AI, no new data collected.
 *
 * Challenges have NO rewards. The owner hasn't approved new XP sources, so `CHALLENGE_REWARDS`
 * is inactive and a test pins that: completing a challenge changes nothing but its tick.
 */
import type { PrismaClient } from "@/generated/prisma/client";
import { addDays, localDay } from "@/features/progress/calendar";
import { mondayIndex } from "@/features/progress/learner-stats";
import { isSuccess } from "@/features/progress/mastery";

const DAY = 86_400_000;

// ---------------------------------------------------------------------------------------------
// Weekly challenges

export interface ChallengeDefinition {
  key: "recall-days" | "review-remembered" | "lessons";
  title: string;
  target: number;
  unit: string;
}

export const WEEKLY_CHALLENGES: readonly ChallengeDefinition[] = [
  { key: "recall-days", title: "Write from memory on 3 days", target: 3, unit: "days" },
  {
    key: "review-remembered",
    title: "Remember 15 characters in reviews",
    target: 15,
    unit: "characters",
  },
  { key: "lessons", title: "Finish 2 lessons", target: 2, unit: "lessons" },
];

/**
 * Reward rules, kept inactive until the owner approves XP sources for challenges. Nothing reads
 * a reward while `active` is false; there is deliberately no code path that awards one.
 */
export const CHALLENGE_REWARDS = { active: false, xp: 0 } as const;

export interface ChallengeProgress extends ChallengeDefinition {
  value: number;
  done: boolean;
}

export interface WeekFacts {
  recallDays: number;
  reviewRemembered: number;
  lessonsCompleted: number;
}

export function challengeProgress(facts: WeekFacts): ChallengeProgress[] {
  const value: Record<ChallengeDefinition["key"], number> = {
    "recall-days": facts.recallDays,
    "review-remembered": facts.reviewRemembered,
    lessons: facts.lessonsCompleted,
  };
  return WEEKLY_CHALLENGES.map((c) => ({
    ...c,
    value: Math.min(value[c.key], c.target),
    done: value[c.key] >= c.target,
  }));
}

// ---------------------------------------------------------------------------------------------
// Today's plan

export interface PlanInput {
  dueNow: number;
  reviewsToday: number;
  nextLesson: { id: string; title: string } | null;
  lessonsToday: number;
  needsWork: number;
  goalMet: boolean;
}

export interface PlanStep {
  key: "review" | "lesson" | "weak" | "goal";
  label: string;
  href: string | null;
  done: boolean;
}

/**
 * Up to four steps, most useful first: due reviews (forgetting is the costliest thing to put
 * off), a new lesson, extra practice for weak characters, then the daily goal. Steps that don't
 * apply are left out rather than shown as impossible.
 */
export function todaysPlan(p: PlanInput): PlanStep[] {
  const steps: PlanStep[] = [];
  if (p.dueNow > 0)
    steps.push({
      key: "review",
      label: `Review ${p.dueNow} character${p.dueNow === 1 ? "" : "s"}`,
      href: "/review",
      done: false,
    });
  else if (p.reviewsToday > 0)
    steps.push({ key: "review", label: "Reviews done", href: null, done: true });
  if (p.lessonsToday > 0)
    steps.push({ key: "lesson", label: "A lesson finished today", href: null, done: true });
  else if (p.nextLesson)
    steps.push({
      key: "lesson",
      label: `Lesson: ${p.nextLesson.title}`,
      href: `/learn/${p.nextLesson.id}`,
      done: false,
    });
  if (p.needsWork > 0)
    steps.push({
      key: "weak",
      label: "Practise characters that need work",
      href: "/practice/weak",
      done: false,
    });
  steps.push({ key: "goal", label: "Reach your daily XP goal", href: null, done: p.goalMet });
  return steps;
}

// ---------------------------------------------------------------------------------------------
// Data

export interface DayAndWeek {
  today: { reviews: number; lessons: number };
  week: WeekFacts & { start: string };
}

/** Counts for today and the current Monday-first week, in the learner's time zone. */
export async function getDayAndWeek(
  prisma: PrismaClient,
  userId: string,
  timezone: string,
  now: Date = new Date(),
): Promise<DayAndWeek> {
  const today = localDay(now, timezone);
  const start = addDays(today, -mondayIndex(today));
  // Generous window in UTC, then exact local days in memory (time zones are at most ±14 h).
  const since = new Date(new Date(`${start}T00:00:00Z`).getTime() - DAY);
  const [results, lessons] = await Promise.all([
    prisma.attemptCharacterResult.findMany({
      where: {
        userId,
        mode: "INDEPENDENT",
        result: { not: "SKIPPED" },
        occurredAt: { gte: since, lte: now },
      },
      select: {
        occurredAt: true,
        result: true,
        characterId: true,
        attempt: { select: { session: { select: { type: true } } } },
      },
    }),
    prisma.lessonProgress.findMany({
      where: { userId, status: "COMPLETED", completedAt: { gte: since, lte: now } },
      select: { completedAt: true },
    }),
  ]);
  const inWeek = (d: Date) => localDay(d, timezone) >= start;
  const isToday = (d: Date) => localDay(d, timezone) === today;
  const weekResults = results.filter((r) => inWeek(r.occurredAt));
  const reviews = weekResults.filter((r) => r.attempt.session?.type === "REVIEW");
  const weekLessons = lessons.filter((l) => inWeek(l.completedAt!));
  return {
    today: {
      reviews: reviews.filter((r) => isToday(r.occurredAt)).length,
      lessons: weekLessons.filter((l) => isToday(l.completedAt!)).length,
    },
    week: {
      start,
      recallDays: new Set(weekResults.map((r) => localDay(r.occurredAt, timezone))).size,
      // Distinct characters, so reviewing one twice counts once.
      reviewRemembered: new Set(
        reviews.filter((r) => isSuccess(r.result)).map((r) => r.characterId),
      ).size,
      lessonsCompleted: weekLessons.length,
    },
  };
}
