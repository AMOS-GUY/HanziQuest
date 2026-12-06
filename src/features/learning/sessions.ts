import type { PrismaClient } from "@/generated/prisma/client";
import { DomainError } from "@/features/administration/services";
import {
  isLearnerVisible,
  LEARNER_REVIEWABLE_CHARACTER,
  LEARNER_VISIBLE_LESSON,
  VISIBILITY_SELECT,
} from "@/features/curriculum/visibility";
import { isRepeatedMistake, sortByPriority } from "@/features/review/priority";
import { getLessonStatesForLevel } from "@/features/progression/lesson-states";
import { applyLessonCompletion, lockLearner, type ProgressDelta } from "@/features/progress/record";

export const MIN_ENGAGED_RATIO = 0.5;

/**
 * Continues a lesson session after a reload or browser restart (D-110), or starts a new one.
 * The saved session is reused only when it is this learner's, for this lesson, and not finished;
 * otherwise a new session starts and `resumed` is false, so the device starts the lesson over
 * (completion needs every exercise attempted in one session).
 */
export async function resumeOrStartLessonSession(
  prisma: PrismaClient,
  userId: string,
  lessonId: string,
  resumeSessionId?: string,
) {
  if (resumeSessionId) {
    const existing = await prisma.learningSession.findFirst({
      where: {
        id: resumeSessionId,
        userId,
        lessonId,
        type: "LESSON",
        completedAt: null,
        endedAt: null,
      },
    });
    if (existing) {
      // The same visibility and lock rules as a new start.
      await assertLessonStartable(prisma, userId, lessonId);
      return { session: existing, resumed: true };
    }
  }
  return { session: await startLessonSession(prisma, userId, lessonId), resumed: false };
}

async function assertLessonStartable(prisma: PrismaClient, userId: string, lessonId: string) {
  const lesson = await prisma.lesson.findUnique({
    where: { id: lessonId },
    select: {
      id: true,
      status: true,
      unit: { select: { levelId: true, ...VISIBILITY_SELECT.unit.select } },
    },
  });
  if (!lesson || !isLearnerVisible(lesson)) throw new DomainError("not_found", "Lesson not found.");
  const { states } = await getLessonStatesForLevel(prisma, userId, lesson.unit.levelId);
  if (states.get(lessonId) === "LOCKED")
    throw new DomainError("forbidden", "Complete the previous lesson first.");
}

/** Starts a lesson session. Refuses locked or unpublished lessons. */
export async function startLessonSession(prisma: PrismaClient, userId: string, lessonId: string) {
  await assertLessonStartable(prisma, userId, lessonId);
  return prisma.$transaction(async (tx) => {
    const session = await tx.learningSession.create({ data: { userId, lessonId, type: "LESSON" } });
    // Mark the lesson in progress if it has no progress yet, and leave any existing row alone
    // (IN_PROGRESS, COMPLETED or TESTED_OUT). This is a single INSERT … ON CONFLICT DO NOTHING:
    // an `upsert` here reads, then inserts, so two concurrent first starts both inserted, and one
    // failed with a unique-constraint error (500).
    await tx.lessonProgress.createMany({
      data: [{ userId, lessonId, status: "IN_PROGRESS" }],
      skipDuplicates: true,
    });
    return session;
  });
}

/**
 * Completes a lesson session once every exercise in the lesson has at least one attempt
 * recorded in this session. Idempotent.
 *
 * A lesson with no published exercises can't be completed: there is nothing to practise, so it
 * earns no completion, XP, achievement, daily-goal credit or unlock. Both completion paths (the
 * API route and offline sync) come through here.
 */
export async function completeLessonSession(
  prisma: PrismaClient,
  userId: string,
  sessionId: string,
) {
  const session = await prisma.learningSession.findUnique({ where: { id: sessionId } });
  if (!session || session.userId !== userId)
    throw new DomainError("not_found", "Session not found.");
  if (session.type === "REVIEW") {
    if (!session.endedAt) {
      const now = new Date();
      await prisma.learningSession.update({
        where: { id: sessionId },
        data: { endedAt: now, completedAt: now },
      });
    }
    return { lessonId: null, nextLessonId: null, progress: null };
  }
  if (!session.lessonId) throw new DomainError("not_found", "Session not found.");
  const lessonId = session.lessonId;
  // Completion follows the same visibility rule as starting and attempts (M17): a lesson
  // unpublished, or whose curriculum was archived, since the session started can't be completed.
  const visible = await prisma.lesson.findUnique({
    where: { id: lessonId },
    select: VISIBILITY_SELECT,
  });
  if (!visible || !isLearnerVisible(visible))
    throw new DomainError("not_found", "Lesson not found.");

  const [exercises, attempts] = await Promise.all([
    // Only published exercises are shown to learners, so only they are required.
    prisma.lessonExercise.findMany({
      where: { lessonId, exercise: { status: "PUBLISHED" } },
      select: { exerciseId: true },
    }),
    prisma.exerciseAttempt.findMany({
      // Preview practice never counts towards completion (D-085).
      where: { sessionId, userId, countsForProgress: true },
      select: { exerciseId: true, result: true },
    }),
  ]);
  // Without this, both guards below pass vacuously (0 remaining, 0 of 0 engaged). A session
  // completed before this check existed stays idempotent: completing it again changes nothing.
  if (exercises.length === 0 && !session.completedAt) {
    throw new DomainError("conflict", "This lesson has no exercises yet.");
  }
  const done = new Set(attempts.map((a) => a.exerciseId));
  const remaining = exercises.filter((e) => !done.has(e.exerciseId)).length;
  if (remaining > 0) {
    throw new DomainError(
      "conflict",
      `${remaining} exercise${remaining === 1 ? "" : "s"} still to do.`,
    );
  }
  // Skipping stays available (e.g. for learners who cannot draw), but a lesson only counts as
  // completed when at least half of its exercises were genuinely attempted.
  const engaged = new Set(attempts.filter((a) => a.result !== "SKIPPED").map((a) => a.exerciseId));
  if (engaged.size < Math.ceil(exercises.length * MIN_ENGAGED_RATIO)) {
    throw new DomainError(
      "conflict",
      "Too many exercises were skipped to complete this lesson. Try a few more, then finish again.",
    );
  }

  const now = new Date();
  const progress: ProgressDelta | null = await prisma.$transaction(async (tx) => {
    await lockLearner(tx, userId);
    if (!session.completedAt) {
      await tx.learningSession.update({
        where: { id: sessionId },
        data: { completedAt: now, endedAt: now },
      });
    }
    const progress = await tx.lessonProgress.findUnique({
      where: { userId_lessonId: { userId, lessonId } },
    });
    if (progress?.status !== "COMPLETED") {
      await tx.lessonProgress.upsert({
        where: { userId_lessonId: { userId, lessonId } },
        create: { userId, lessonId, status: "COMPLETED", completedAt: now },
        update: { status: "COMPLETED", completedAt: progress?.completedAt ?? now },
      });
      return applyLessonCompletion(tx, userId, lessonId, now);
    }
    return null;
  });

  const lesson = await prisma.lesson.findUniqueOrThrow({
    where: { id: lessonId },
    select: { unit: { select: { levelId: true } } },
  });
  const { lessons, states } = await getLessonStatesForLevel(prisma, userId, lesson.unit.levelId);
  const next = lessons.find((l) => {
    const s = states.get(l.id);
    return s === "AVAILABLE" || s === "IN_PROGRESS";
  });
  return { lessonId, nextLessonId: next?.id ?? null, progress };
}

export const REVIEW_BATCH_SIZE = 10;

const REVIEW_EXERCISE_SELECT = {
  where: {
    type: "FREEHAND_WRITING",
    status: "PUBLISHED",
    lessons: { some: { lesson: LEARNER_VISIBLE_LESSON } },
  },
  take: 1,
  select: { id: true },
} as const;

export interface DueReview {
  characterId: string;
  hanzi: string;
  /** For a placement check: when it became due (now). */
  dueAt: Date;
  exerciseId: string;
  /**
   * "scheduled": the spaced-repetition schedule says it is due.
   * "placement": introduced in a lesson the learner tested out of by placement and never
   * written yet. Placement only checked recognition, so recall is confirmed here once.
   */
  kind: "scheduled" | "placement";
  /** Forgotten several times after being learned (scheduled reviews only). */
  repeatedMistake?: boolean;
}

/**
 * Characters from lessons the learner tested out of by placement that they have never written
 * (no review schedule yet), in curriculum order. They are due now. Writing one creates its
 * schedule through the normal replay (`recomputeCharacter`), which removes it from this list;
 * nothing here writes mastery or schedules (D-044).
 */
function placementCheckWhere(userId: string) {
  return {
    ...LEARNER_REVIEWABLE_CHARACTER,
    reviewSchedules: { none: { userId } },
    lessons: {
      some: {
        isNew: true,
        lesson: { ...LEARNER_VISIBLE_LESSON, progress: { some: { userId, status: "TESTED_OUT" } } },
      },
    },
  } as const;
}

export async function countPlacementChecks(prisma: PrismaClient, userId: string) {
  return prisma.character.count({ where: placementCheckWhere(userId) });
}

export async function getPlacementChecks(
  prisma: PrismaClient,
  userId: string,
  now: Date,
  limit: number,
): Promise<DueReview[]> {
  if (limit <= 0) return [];
  const rows = await prisma.lessonCharacter.findMany({
    where: {
      isNew: true,
      lesson: { ...LEARNER_VISIBLE_LESSON, progress: { some: { userId, status: "TESTED_OUT" } } },
      character: placementCheckWhere(userId),
    },
    orderBy: [
      { lesson: { unit: { level: { level: "asc" } } } },
      { lesson: { unit: { position: "asc" } } },
      { lesson: { position: "asc" } },
      { position: "asc" },
    ],
    select: {
      character: { select: { id: true, hanzi: true, exercises: REVIEW_EXERCISE_SELECT } },
    },
  });
  const seen = new Set<string>();
  const checks: DueReview[] = [];
  for (const { character } of rows) {
    if (seen.has(character.id) || !character.exercises[0]) continue;
    seen.add(character.id);
    checks.push({
      characterId: character.id,
      hanzi: character.hanzi,
      dueAt: now,
      exerciseId: character.exercises[0].id,
      kind: "placement",
    });
    if (checks.length >= limit) break;
  }
  return checks;
}

/** Most due schedules considered for one queue (a long break can leave hundreds due). */
const DUE_SCAN_LIMIT = 500;

/**
 * What to review now, each with the free-writing exercise used to review it: scheduled reviews
 * that are due, most at risk first (V3 A, `features/review/priority.ts`: late relative to the
 * interval, weak recall, repeated mistakes), then placement checks. The order only decides which
 * due characters come first; the schedule itself is the replay's (D-020) and doesn't change.
 * Only characters taught in a lesson the learner can see are included.
 */
export async function getDueReviews(
  prisma: PrismaClient,
  userId: string,
  now: Date = new Date(),
  limit = REVIEW_BATCH_SIZE,
): Promise<DueReview[]> {
  const due = await prisma.reviewSchedule.findMany({
    where: { userId, dueAt: { lte: now }, character: LEARNER_REVIEWABLE_CHARACTER },
    orderBy: [{ dueAt: "asc" }, { characterId: "asc" }],
    take: DUE_SCAN_LIMIT,
    select: {
      dueAt: true,
      intervalDays: true,
      lapses: true,
      character: {
        select: {
          id: true,
          hanzi: true,
          exercises: REVIEW_EXERCISE_SELECT,
          masteries: {
            where: { userId },
            select: {
              independentAttempts: true,
              independentSuccesses: true,
              lastTechniqueOk: true,
            },
          },
        },
      },
    },
  });
  const ranked = sortByPriority(
    due.map((d) => {
      const m = d.character.masteries[0];
      return {
        characterId: d.character.id,
        dueAt: d.dueAt,
        intervalDays: d.intervalDays,
        lapses: d.lapses,
        independentAttempts: m?.independentAttempts ?? 0,
        independentSuccesses: m?.independentSuccesses ?? 0,
        lastTechniqueOk: m?.lastTechniqueOk ?? null,
        hanzi: d.character.hanzi,
        exerciseId: d.character.exercises[0]!.id,
      };
    }),
    now,
  ).slice(0, limit);
  const scheduled = ranked.map<DueReview>((d) => ({
    characterId: d.characterId,
    hanzi: d.hanzi,
    dueAt: d.dueAt,
    exerciseId: d.exerciseId,
    kind: "scheduled",
    repeatedMistake: isRepeatedMistake(d),
  }));
  return [
    ...scheduled,
    ...(await getPlacementChecks(prisma, userId, now, limit - scheduled.length)),
  ];
}

/** Starts a review session. Refused when nothing is due. */
export async function startReviewSession(
  prisma: PrismaClient,
  userId: string,
  now: Date = new Date(),
) {
  const due = await getDueReviews(prisma, userId, now);
  if (due.length === 0) throw new DomainError("conflict", "Nothing is due for review right now.");
  const session = await prisma.learningSession.create({ data: { userId, type: "REVIEW" } });
  return { session, due };
}
