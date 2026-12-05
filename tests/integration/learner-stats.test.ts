import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { registerUser } from "@/features/authentication/register";
import { importCurriculumContent } from "@/features/curriculum/import-content";
import { validateCurriculumContent } from "@/features/curriculum/validate-content";
import { loadStrokeData } from "@/features/curriculum/stroke-data";
import { submitAttempt } from "@/features/exercises/attempts";
import { startReviewSession } from "@/features/learning/sessions";
import { challengeProgress, getDayAndWeek } from "@/features/learning/plan";
import { getReviewInsights } from "@/features/review/insights";
import { getLearnerStats } from "@/features/progress/learner-stats";
import { fromMakeMeAHanzi } from "@/features/handwriting/reference";
import { toInk } from "../support/handwriting-fixtures";
import { ensureRoles, testPrisma, uniqueEmail } from "./helpers";

const prisma = testPrisma();
const RUN = `${Date.now()}`;
let lesson1: string;
let curriculumId: string;

function ink(hanzi: string, seed = 1) {
  return toInk(fromMakeMeAHanzi(hanzi, loadStrokeData(hanzi)!.medians).medians, { seed });
}

async function newUser() {
  const r = await registerUser(prisma, {
    acceptTerms: true,
    confirmAge: true,
    displayName: "L",
    email: uniqueEmail("stats"),
    password: "password-1234",
  });
  if (!r.ok) throw new Error("setup");
  await prisma.profile.update({
    where: { userId: r.userId },
    data: { onboardingCompletedAt: new Date() },
  });
  return r.userId;
}

async function freehand(hanzi: string) {
  const row = await prisma.lessonExercise.findFirstOrThrow({
    where: { lessonId: lesson1, exercise: { key: `char:${hanzi}:freehand` } },
    include: { exercise: true },
  });
  return row.exercise;
}

async function write(
  userId: string,
  target: string,
  written: string,
  extra: { sessionId?: string; now?: Date } = {},
) {
  const ex = await freehand(target);
  return submitAttempt(
    prisma,
    userId,
    {
      clientEventId: randomUUID(),
      exerciseId: ex.id,
      occurredAt: (extra.now ?? new Date()).toISOString(),
      kind: "writing",
      drawings: [ink(written, 3)],
      ...(extra.sessionId ? { sessionId: extra.sessionId } : {}),
    },
    extra.now ? { now: extra.now } : {},
  );
}

beforeAll(async () => {
  await ensureRoles(prisma);
  const content = validateCurriculumContent(
    {
      curriculum: {
        slug: `stats-${RUN}`,
        name: "Stats IT",
        framework: "CUSTOM",
        version: `stats-${RUN}`,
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
  curriculumId = summary.curriculumId;
  const lessons = await prisma.lesson.findMany({
    where: { unit: { level: { curriculumId } } },
    orderBy: { position: "asc" },
  });
  lesson1 = lessons[0]!.id;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("learner stats", () => {
  it("is empty for a new learner, with whole Monday-first weeks", async () => {
    const user = await newUser();
    const stats = await getLearnerStats(prisma, user);
    expect(stats.activeDays).toBe(0);
    expect(stats.goalDays).toBe(0);
    expect(stats.recall.all).toEqual({ attempts: 0, correct: 0 });
    expect(stats.lessons.completed + stats.lessons.testedOut).toBe(0);
    expect(stats.lessons.total).toBeGreaterThanOrEqual(2);
    expect(stats.characters).toEqual({ practised: 0, learned: 0 });
    expect(stats.calendar.flat().filter((d) => d.day === stats.today)).toHaveLength(1);
    expect(stats.weeklyXp.every((w) => w.xp === 0)).toBe(true);
  });

  it("counts recall accuracy from counted results, reviews separately, and today's activity", async () => {
    const user = await newUser();
    await write(user, "你", "我");
    await write(user, "好", "好");
    const stats = await getLearnerStats(prisma, user);
    expect(stats.recall.all).toEqual({ attempts: 2, correct: 1 });
    expect(stats.recall.reviews).toEqual({ attempts: 0, correct: 0 });
    expect(stats.activeDays).toBe(1);
    expect(stats.weeklyXp.at(-1)!.xp).toBeGreaterThan(0);
    expect(stats.characters.practised).toBe(2);

    // A review round a few days later: counted in both figures.
    const later = new Date(Date.now() + 5 * 86_400_000);
    const { session } = await startReviewSession(prisma, user, later);
    await write(user, "好", "好", { sessionId: session.id, now: later });
    const after = await getLearnerStats(prisma, user, later);
    expect(after.recall.all).toEqual({ attempts: 3, correct: 2 });
    expect(after.recall.reviews).toEqual({ attempts: 1, correct: 1 });

    // Outside the 30-day window nothing is counted.
    const far = new Date(Date.now() + 60 * 86_400_000);
    expect((await getLearnerStats(prisma, user, far)).recall.all.attempts).toBe(0);
  });
});

describe("today and this week (V3 E/F)", () => {
  it("counts recall days, distinct characters remembered in reviews, and writes nothing", async () => {
    const user = await newUser();
    // A Wednesday, so Monday and Tuesday of the same week are in range.
    const wed = new Date("2027-01-06T10:00:00Z");
    const mon = new Date("2027-01-04T10:00:00Z");
    const lastSun = new Date("2027-01-03T10:00:00Z");
    await write(user, "你", "你", { now: lastSun }); // previous week: not counted
    await write(user, "好", "好", { now: mon });
    const r = await startReviewSession(prisma, user, wed);
    await write(user, "你", "你", { sessionId: r.session.id, now: wed });
    const xpBefore = await prisma.xPTransaction.count({ where: { userId: user } });

    const facts = await getDayAndWeek(prisma, user, "UTC", wed);
    expect(facts.week).toEqual({
      start: "2027-01-04",
      recallDays: 2,
      reviewRemembered: 1,
      lessonsCompleted: 0,
    });
    expect(facts.today).toEqual({ reviews: 1, lessons: 0 });
    // Challenges have no reward: computing them awards nothing.
    expect(challengeProgress(facts.week).find((c) => c.key === "recall-days")).toMatchObject({
      value: 2,
      done: false,
    });
    expect(await prisma.xPTransaction.count({ where: { userId: user } })).toBe(xpBefore);
  });
});

describe("review insights (V3 A)", () => {
  it("counts the queue, review results and the review streak from the learner's own data", async () => {
    const user = await newUser();
    const empty = await getReviewInsights(prisma, user, "UTC");
    expect(empty).toMatchObject({
      dueNow: 0,
      overdueLong: 0,
      scheduled: 0,
      repeatedMistakes: [],
      lastDays: { reviews: 0, remembered: 0 },
      streak: 0,
    });

    await write(user, "你", "你");
    await write(user, "好", "好");
    const day = 86_400_000;
    const d3 = new Date(Date.now() + 3 * day);
    expect(await getReviewInsights(prisma, user, "UTC", d3)).toMatchObject({
      dueNow: 2,
      overdueLong: 2,
      scheduled: 2,
    });

    // Reviews on two days in a row: a two-day streak, one of two remembered.
    const r1 = await startReviewSession(prisma, user, d3);
    await write(user, "你", "你", { sessionId: r1.session.id, now: d3 });
    const d4 = new Date(d3.getTime() + day);
    const r2 = await startReviewSession(prisma, user, d4);
    await write(user, "好", "我", { sessionId: r2.session.id, now: d4 });
    const insights = await getReviewInsights(prisma, user, "UTC", d4);
    expect(insights.lastDays).toMatchObject({ reviews: 2, remembered: 1 });
    expect(insights.streak).toBe(2);
    // The next day, before reviewing, the streak still stands; two days later it has ended.
    expect(
      (await getReviewInsights(prisma, user, "UTC", new Date(d4.getTime() + day))).streak,
    ).toBe(2);
    expect(
      (await getReviewInsights(prisma, user, "UTC", new Date(d4.getTime() + 2 * day))).streak,
    ).toBe(0);
    // Another learner sees none of it.
    expect((await getReviewInsights(prisma, await newUser(), "UTC", d4)).lastDays.reviews).toBe(0);
  });
});
