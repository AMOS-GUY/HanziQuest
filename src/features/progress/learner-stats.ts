/**
 * Learner statistics for the Progress screen (sprint batch E). Read-only and built only from
 * records the app already keeps: the daily activity rows, the XP ledger's daily totals, lesson
 * progress, and counted per-character results (preview practice is never stored there, D-085).
 *
 * Study time is deliberately absent: attempt durations come from the device and aren't
 * trustworthy, so the app doesn't report minutes studied.
 */
import type { PrismaClient } from "@/generated/prisma/client";
import { isSuccess } from "./mastery";
import { addDays, dateToDay, dayToDate, localDay } from "./calendar";

export const CALENDAR_WEEKS = 6;
export const ACCURACY_WINDOW_DAYS = 30;

export interface CalendarDay {
  day: string;
  xp: number;
  exercises: number;
  goalMet: boolean;
  /** After today: shown empty, never counted. */
  future: boolean;
}

/** ISO weekday, Monday = 0. */
export function mondayIndex(day: string): number {
  return (dayToDate(day).getUTCDay() + 6) % 7;
}

/**
 * Whole weeks (Monday first) ending with the week that contains `today`, oldest first. Pure:
 * `rows` are the learner's DailyActivity rows keyed by day.
 */
export function buildCalendar(
  today: string,
  rows: ReadonlyMap<string, { xp: number; exercises: number; goalMet: boolean }>,
  weeks = CALENDAR_WEEKS,
): CalendarDay[][] {
  const start = addDays(today, -mondayIndex(today) - 7 * (weeks - 1));
  return Array.from({ length: weeks }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => {
      const day = addDays(start, w * 7 + d);
      const r = rows.get(day);
      return {
        day,
        xp: r?.xp ?? 0,
        exercises: r?.exercises ?? 0,
        goalMet: r?.goalMet ?? false,
        future: day > today,
      };
    }),
  );
}

export interface AccuracyFigure {
  attempts: number;
  correct: number;
}

export interface LearnerStats {
  today: string;
  calendar: CalendarDay[][];
  activeDays: number;
  goalDays: number;
  weeklyXp: { weekStart: string; xp: number }[];
  /** Writing from memory in the last 30 days: all of it, and the part done in review rounds. */
  recall: { all: AccuracyFigure; reviews: AccuracyFigure };
  lessons: { completed: number; testedOut: number; total: number };
  characters: { practised: number; learned: number };
}

export async function getLearnerStats(
  prisma: PrismaClient,
  userId: string,
  now: Date = new Date(),
): Promise<LearnerStats> {
  const profile = await prisma.profile.findUnique({
    where: { userId },
    select: { timezone: true },
  });
  const timezone = profile?.timezone ?? "UTC";
  const today = localDay(now, timezone);
  const first = addDays(today, -mondayIndex(today) - 7 * (CALENDAR_WEEKS - 1));
  const since = new Date(now.getTime() - ACCURACY_WINDOW_DAYS * 86_400_000);

  const [days, results, progress, totalLessons, masteries] = await Promise.all([
    prisma.dailyActivity.findMany({
      where: { userId, date: { gte: dayToDate(first), lte: dayToDate(today) } },
      select: { date: true, xpEarned: true, exercisesCompleted: true, goalMet: true },
    }),
    prisma.attemptCharacterResult.findMany({
      where: {
        userId,
        mode: "INDEPENDENT",
        result: { not: "SKIPPED" },
        occurredAt: { gte: since },
      },
      select: { result: true, attempt: { select: { session: { select: { type: true } } } } },
    }),
    prisma.lessonProgress.groupBy({
      by: ["status"],
      where: { userId, status: { in: ["COMPLETED", "TESTED_OUT"] } },
      _count: true,
    }),
    prisma.lesson.count({
      where: {
        status: "PUBLISHED",
        unit: { level: { curriculum: { status: "PUBLISHED" } } },
      },
    }),
    prisma.characterMastery.groupBy({ by: ["level"], where: { userId }, _count: true }),
  ]);

  const rows = new Map(
    days.map((d) => [
      dateToDay(d.date),
      { xp: d.xpEarned, exercises: d.exercisesCompleted, goalMet: d.goalMet },
    ]),
  );
  const calendar = buildCalendar(today, rows);
  const weeklyXp = calendar.map((week) => ({
    weekStart: week[0]!.day,
    xp: week.reduce((t, d) => t + d.xp, 0),
  }));

  const all: AccuracyFigure = { attempts: 0, correct: 0 };
  const reviews: AccuracyFigure = { attempts: 0, correct: 0 };
  for (const r of results) {
    const ok = isSuccess(r.result) ? 1 : 0;
    all.attempts += 1;
    all.correct += ok;
    if (r.attempt.session?.type === "REVIEW") {
      reviews.attempts += 1;
      reviews.correct += ok;
    }
  }

  const count = (status: string) => progress.find((p) => p.status === status)?._count ?? 0;
  const level = (l: string) => masteries.find((m) => m.level === l)?._count ?? 0;
  const flat = calendar.flat().filter((d) => !d.future);

  return {
    today,
    calendar,
    activeDays: flat.filter((d) => d.exercises > 0 || d.xp > 0).length,
    goalDays: flat.filter((d) => d.goalMet).length,
    weeklyXp,
    recall: { all, reviews },
    lessons: { completed: count("COMPLETED"), testedOut: count("TESTED_OUT"), total: totalLessons },
    characters: {
      practised: masteries.reduce((t, m) => t + m._count, 0),
      learned: level("FAMILIAR") + level("MASTERED"),
    },
  };
}
