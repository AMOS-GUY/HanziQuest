/**
 * Handwriting persistence (D-110), server side.
 *
 * - A lesson practised online continues its session after a reload only when that session is the
 *   learner's own, for the same lesson and still open; otherwise a new one starts.
 * - An attempt written ahead to the device's outbox can reach the server twice (the direct
 *   request and a later upload, or both at once). It is stored, graded and rewarded once.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { registerUser } from "@/features/authentication/register";
import { importCurriculumContent } from "@/features/curriculum/import-content";
import { validateCurriculumContent } from "@/features/curriculum/validate-content";
import { loadStrokeData } from "@/features/curriculum/stroke-data";
import { submitAttempt } from "@/features/exercises/attempts";
import {
  completeLessonSession,
  resumeOrStartLessonSession,
  startLessonSession,
} from "@/features/learning/sessions";
import { processSyncBatch } from "@/features/offline/sync-service";
import { fromMakeMeAHanzi } from "@/features/handwriting/reference";
import { toInk } from "../support/handwriting-fixtures";
import { ensureRoles, testPrisma, uniqueEmail } from "./helpers";

const prisma = testPrisma();
const RUN = `${Date.now()}`;
let lesson1: string;
let lesson2: string;

function ink(hanzi: string, seed = 1) {
  return toInk(fromMakeMeAHanzi(hanzi, loadStrokeData(hanzi)!.medians).medians, { seed });
}

async function newUser() {
  const r = await registerUser(prisma, {
    acceptTerms: true,
    confirmAge: true,
    displayName: "Drafts",
    email: uniqueEmail("drafts"),
    password: "password-1234",
  });
  if (!r.ok) throw new Error("setup");
  await prisma.profile.update({
    where: { userId: r.userId },
    data: { timezone: "UTC", onboardingCompletedAt: new Date() },
  });
  return r.userId;
}

async function lessonExercises(lessonId: string) {
  const rows = await prisma.lessonExercise.findMany({
    where: { lessonId, exercise: { status: "PUBLISHED" } },
    orderBy: { position: "asc" },
    include: { exercise: true },
  });
  return rows.map((r) => r.exercise);
}

function answer(e: { id: string; type: string; evaluationConfig: unknown }, sessionId?: string) {
  const chars = (e.evaluationConfig as { characters: string[] }).characters;
  return {
    clientEventId: randomUUID(),
    exerciseId: e.id,
    occurredAt: new Date().toISOString(),
    ...(sessionId ? { sessionId } : {}),
    ...(e.type === "GUIDED_STROKE"
      ? { kind: "guided" as const, mistakes: 0 }
      : { kind: "writing" as const, drawings: chars.map((c, i) => ink(c, i + 1)) }),
  };
}

beforeAll(async () => {
  await ensureRoles(prisma);
  const content = validateCurriculumContent(
    {
      curriculum: {
        slug: `drafts-${RUN}`,
        name: "Drafts IT",
        framework: "CUSTOM",
        version: `drafts-${RUN}`,
        source: "integration test",
        licenseStatus: "ORIGINAL",
        verification: "PROVISIONAL",
      },
      level: { level: 1, name: "L1" },
      characters: {
        你: { pinyin: "nǐ", meaning: "you" },
        好: { pinyin: "hǎo", meaning: "good" },
        我: { pinyin: "wǒ", meaning: "I" },
      },
      units: [
        {
          slug: "u1",
          title: "U1",
          lessons: [
            {
              slug: "l1",
              title: "L1",
              words: [{ simplified: "你好", pinyin: "nǐ hǎo", meaning: "hello" }],
            },
            { slug: "l2", title: "L2", words: [{ simplified: "我", pinyin: "wǒ", meaning: "I" }] },
          ],
        },
      ],
    },
    loadStrokeData,
  );
  expect(content.ok).toBe(true);
  const summary = await importCurriculumContent(prisma, content.content!, {
    publishNewLessons: true,
    lookupStrokes: loadStrokeData,
  });
  const lessons = await prisma.lesson.findMany({
    where: { unit: { level: { curriculumId: summary.curriculumId } } },
    orderBy: { position: "asc" },
  });
  lesson1 = lessons[0]!.id;
  lesson2 = lessons[1]!.id;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("continuing a lesson session after a reload", () => {
  it("continues the learner's own open session for the same lesson", async () => {
    const user = await newUser();
    const first = await resumeOrStartLessonSession(prisma, user, lesson1);
    expect(first.resumed).toBe(false);
    const again = await resumeOrStartLessonSession(prisma, user, lesson1, first.session.id);
    expect(again).toMatchObject({ resumed: true, session: { id: first.session.id } });
    expect(await prisma.learningSession.count({ where: { userId: user } })).toBe(1);
  });

  it("starts a new session for a finished session, another lesson's or another learner's", async () => {
    const user = await newUser();
    const other = await newUser();
    const theirs = await startLessonSession(prisma, other, lesson1);
    const viaOther = await resumeOrStartLessonSession(prisma, user, lesson1, theirs.id);
    expect(viaOther.resumed).toBe(false);
    expect(viaOther.session.id).not.toBe(theirs.id);
    expect(viaOther.session.userId).toBe(user);

    const unknown = await resumeOrStartLessonSession(prisma, user, lesson1, "not-a-session");
    expect(unknown.resumed).toBe(false);

    const ended = await startLessonSession(prisma, user, lesson1);
    await prisma.learningSession.update({
      where: { id: ended.id },
      data: { completedAt: new Date(), endedAt: new Date() },
    });
    const afterEnd = await resumeOrStartLessonSession(prisma, user, lesson1, ended.id);
    expect(afterEnd.resumed).toBe(false);
    expect(afterEnd.session.id).not.toBe(ended.id);
  });

  it("keeps the lock: a saved session never opens a locked lesson", async () => {
    const user = await newUser();
    // A session row for the locked lesson (as if saved before the lesson re-locked; normally
    // impossible). Continuing it is still refused.
    const row = await prisma.learningSession.create({
      data: { userId: user, lessonId: lesson2, type: "LESSON" },
    });
    await expect(resumeOrStartLessonSession(prisma, user, lesson2, row.id)).rejects.toThrow(
      /previous lesson/,
    );
  });

  it("completes the lesson with attempts from before and after the reload", async () => {
    const user = await newUser();
    const list = await lessonExercises(lesson1);
    expect(list.length).toBeGreaterThan(1);
    const { session } = await resumeOrStartLessonSession(prisma, user, lesson1);
    const half = Math.ceil(list.length / 2);
    for (const e of list.slice(0, half)) await submitAttempt(prisma, user, answer(e, session.id));
    // Reload: the device asks to continue the saved session.
    const resumed = await resumeOrStartLessonSession(prisma, user, lesson1, session.id);
    expect(resumed.resumed).toBe(true);
    for (const e of list.slice(half)) await submitAttempt(prisma, user, answer(e, session.id));
    const done = await completeLessonSession(prisma, user, session.id);
    expect(done.lessonId).toBe(lesson1);
    const progress = await prisma.lessonProgress.findUniqueOrThrow({
      where: { userId_lessonId: { userId: user, lessonId: lesson1 } },
    });
    expect(progress.status).toBe("COMPLETED");
  });
});

describe("an attempt that reaches the server twice", () => {
  async function counts(user: string) {
    const [attempts, xp, results] = await Promise.all([
      prisma.exerciseAttempt.count({ where: { userId: user } }),
      prisma.xPTransaction.count({ where: { userId: user, reason: "EXERCISE_COMPLETED" } }),
      prisma.attemptCharacterResult.count({ where: { attempt: { userId: user } } }),
    ]);
    return { attempts, xp, results };
  }

  it("direct request, then the outbox upload of the same event: stored and rewarded once", async () => {
    const user = await newUser();
    const [ex] = await lessonExercises(lesson1);
    const { session } = await resumeOrStartLessonSession(prisma, user, lesson1);
    const body = answer(ex!, session.id);
    const direct = await submitAttempt(prisma, user, body);
    expect(direct.duplicate).toBe(false);
    const before = await counts(user);

    const upload = await processSyncBatch(prisma, user, {
      deviceId: randomUUID(),
      events: [
        {
          id: body.clientEventId,
          type: "attempt",
          clientCreatedAt: new Date().toISOString(),
          payload: body,
        },
      ],
    });
    // The sync event is new to the server, so it is "processed"; the attempt inside it is
    // already stored, so nothing changes.
    expect(upload.results[0]?.status).not.toBe("rejected");
    expect(await counts(user)).toEqual(before);
    expect(before.attempts).toBe(1);
    expect(before.xp).toBe(1);
  });

  it("both at the same time (a stale write-ahead copy uploaded during the request): once", async () => {
    const user = await newUser();
    const [ex] = await lessonExercises(lesson1);
    const { session } = await resumeOrStartLessonSession(prisma, user, lesson1);
    const body = answer(ex!, session.id);
    const deviceId = randomUUID();
    const outcomes = await Promise.allSettled([
      submitAttempt(prisma, user, body),
      processSyncBatch(prisma, user, {
        deviceId,
        events: [
          {
            id: body.clientEventId,
            type: "attempt",
            clientCreatedAt: new Date().toISOString(),
            payload: body,
          },
        ],
      }),
      submitAttempt(prisma, user, body),
    ]);
    expect(outcomes.every((o) => o.status === "fulfilled")).toBe(true);
    const c = await counts(user);
    expect(c.attempts).toBe(1);
    expect(c.xp).toBe(1);
    const chars = (ex!.evaluationConfig as { characters: string[] }).characters.length;
    if (ex!.type !== "GUIDED_STROKE") expect(c.results).toBe(chars);
  });
});
