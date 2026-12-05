import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { registerUser } from "@/features/authentication/register";
import { importCurriculumContent } from "@/features/curriculum/import-content";
import { validateCurriculumContent } from "@/features/curriculum/validate-content";
import { loadStrokeData } from "@/features/curriculum/stroke-data";
import { submitAttempt } from "@/features/exercises/attempts";
import {
  getCharacterLibrary,
  getPracticeSuggestions,
  getWeakPracticeExerciseIds,
  getWordList,
  getWritingHistory,
} from "@/features/learning/library";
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
    email: uniqueEmail("library"),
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

async function write(userId: string, target: string, written: string, seed = 3) {
  const ex = await freehand(target);
  return submitAttempt(prisma, userId, {
    clientEventId: randomUUID(),
    exerciseId: ex.id,
    occurredAt: new Date().toISOString(),
    kind: "writing",
    drawings: [ink(written, seed)],
  });
}

beforeAll(async () => {
  await ensureRoles(prisma);
  const content = validateCurriculumContent(
    {
      curriculum: {
        slug: `library-${RUN}`,
        name: "Library IT",
        framework: "CUSTOM",
        version: `library-${RUN}`,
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

describe("character library", () => {
  it("lists visible characters once each, with search by hanzi, toneless pinyin and meaning", async () => {
    const user = await newUser();
    const { total, characters } = await getCharacterLibrary(prisma, user);
    const hanzi = characters.map((c) => c.hanzi);
    expect(new Set(hanzi).size).toBe(hanzi.length);
    expect(total).toBe(characters.length);
    expect(hanzi).toEqual(expect.arrayContaining(["你", "好", "我"]));
    expect(characters.every((c) => c.level === null && !c.due && !c.needsWork)).toBe(true);

    const byPinyin = await getCharacterLibrary(prisma, user, { query: "hao3" });
    expect(byPinyin.characters.map((c) => c.hanzi)).toContain("好");
    expect(byPinyin.characters.map((c) => c.hanzi)).not.toContain("你");
    const byHanzi = await getCharacterLibrary(prisma, user, { query: "我" });
    expect(byHanzi.characters.map((c) => c.hanzi)).toEqual(["我"]);
    const byMeaning = await getCharacterLibrary(prisma, user, { query: "GOOD" });
    expect(byMeaning.characters.map((c) => c.hanzi)).toContain("好");
  });

  it("hides characters whose curriculum is unpublished", async () => {
    const user = await newUser();
    const before = await getCharacterLibrary(prisma, user);
    await prisma.curriculum.update({ where: { id: curriculumId }, data: { status: "ARCHIVED" } });
    try {
      const after = await getCharacterLibrary(prisma, user);
      // Other test curricula may still publish 你; ours alone must not keep the total.
      expect(after.total).toBeLessThanOrEqual(before.total);
      const lessons = after.characters.map((c) => c.lesson.id);
      expect(lessons).not.toContain(lesson1);
    } finally {
      await prisma.curriculum.update({
        where: { id: curriculumId },
        data: { status: "PUBLISHED" },
      });
    }
  });

  it("marks a character as needing work after a failed recall and suggests it", async () => {
    const user = await newUser();
    const wrong = await write(user, "你", "我");
    expect(["TRY_AGAIN", "NEEDS_IMPROVEMENT"]).toContain(wrong.result);
    await write(user, "好", "好");

    const weak = await getCharacterLibrary(prisma, user, { filter: "needs-work" });
    expect(weak.characters.map((c) => c.hanzi)).toContain("你");
    expect(weak.characters.map((c) => c.hanzi)).not.toContain("好");

    const suggestions = await getPracticeSuggestions(prisma, user, 5);
    expect(suggestions[0]?.hanzi).toBe("你");

    // The practice round uses a visible free-writing exercise per weak character.
    const round = await getWeakPracticeExerciseIds(prisma, user);
    expect(round.length).toBeGreaterThanOrEqual(1);
    const first = await prisma.exercise.findUniqueOrThrow({
      where: { id: round[0]! },
      select: { type: true, status: true, character: { select: { hanzi: true } } },
    });
    expect(first).toEqual({
      type: "FREEHAND_WRITING",
      status: "PUBLISHED",
      character: { hanzi: "你" },
    });
    expect(await getWeakPracticeExerciseIds(prisma, await newUser())).toEqual([]);

    const notStarted = await getCharacterLibrary(prisma, user, { filter: "not-started" });
    expect(notStarted.characters.map((c) => c.hanzi)).toContain("我");
    expect(notStarted.characters.map((c) => c.hanzi)).not.toContain("好");

    // Due filter reads the replayed schedule only.
    const later = new Date(Date.now() + 365 * 86_400_000);
    const due = await getCharacterLibrary(prisma, user, { filter: "due", now: later });
    expect(due.characters.map((c) => c.hanzi)).toEqual(expect.arrayContaining(["你", "好"]));
  });

  it("returns the learner's own history only, newest first, with measures kept apart", async () => {
    const user = await newUser();
    const other = await newUser();
    await write(user, "好", "我", 4);
    await write(user, "好", "好", 5);
    await write(other, "好", "好", 6);
    const character = await prisma.character.findUniqueOrThrow({ where: { hanzi: "好" } });

    const history = await getWritingHistory(prisma, user, character.id);
    expect(history.recent).toHaveLength(2);
    expect(history.recent[0]!.occurredAt.getTime()).toBeGreaterThanOrEqual(
      history.recent[1]!.occurredAt.getTime(),
    );
    expect(history.mastery?.recall.attempts).toBe(2);
    expect(history.mastery?.recall.successes).toBe(1);
    expect(history.nextReviewAt).not.toBeNull();

    const empty = await getWritingHistory(prisma, await newUser(), character.id);
    expect(empty).toEqual({ mastery: null, nextReviewAt: null, needsWork: false, recent: [] });
  });

  it("lists visible words once, searchable, with the learner's lesson state", async () => {
    const user = await newUser();
    const all = await getWordList(prisma, user);
    const ids = all.words.map((w) => w.id);
    expect(new Set(ids).size).toBe(ids.length);
    // Words are shared across curricula, so 你好 may be listed under another test's lesson.
    const ours = all.words.filter((w) => w.simplified === "你好");
    expect(ours).toHaveLength(1);
    expect(ours[0]!.lessonDone).toBe(false);
    expect(ours[0]!.provisional).toBe(true);

    for (const query of ["好", "nihao", "HELLO"]) {
      const found = await getWordList(prisma, user, { query });
      expect(
        found.words.map((w) => w.id),
        query,
      ).toContain(ours[0]!.id);
    }
    const none = await getWordList(prisma, user, { query: "zzzz" });
    expect(none.words).toEqual([]);
    expect(none.total).toBe(all.total);

    await prisma.lessonProgress.create({
      data: { userId: user, lessonId: ours[0]!.lesson.id, status: "TESTED_OUT" },
    });
    const after = await getWordList(prisma, user, { query: "nihao" });
    expect(after.words.find((w) => w.id === ours[0]!.id)?.lessonDone).toBe(true);
  });
});
