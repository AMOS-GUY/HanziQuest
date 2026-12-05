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
import {
  LIBRARY_FILTERS,
  matchesFilter,
  matchesQuery,
  type LibraryFilter,
} from "@/features/learning/library-rules";
import { LEARNER_VISIBLE_LESSON } from "@/features/curriculum/visibility";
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

/** The pre-V3 in-memory algorithm, kept here as the reference the SQL must agree with. */
async function reference(userId: string, query: string, filter: LibraryFilter, now: Date) {
  const rows = await prisma.lessonCharacter.findMany({
    where: { isNew: true, lesson: LEARNER_VISIBLE_LESSON },
    orderBy: [
      { lesson: { unit: { level: { level: "asc" } } } },
      { lesson: { unit: { position: "asc" } } },
      { lesson: { position: "asc" } },
      { position: "asc" },
      { lessonId: "asc" },
      { characterId: "asc" },
    ],
    select: {
      character: {
        select: { id: true, hanzi: true, pinyin: true, pinyinAlternatives: true, meaning: true },
      },
    },
  });
  const seen = new Set<string>();
  const unique = rows.filter((r) => !seen.has(r.character.id) && (seen.add(r.character.id), true));
  const ids = unique.map((r) => r.character.id);
  const [masteries, due] = await Promise.all([
    prisma.characterMastery.findMany({ where: { userId, characterId: { in: ids } } }),
    prisma.reviewSchedule.findMany({
      where: { userId, characterId: { in: ids }, dueAt: { lte: now } },
    }),
  ]);
  const byId = new Map(masteries.map((m) => [m.characterId, m]));
  const dueIds = new Set(due.map((d) => d.characterId));
  return {
    total: unique.length,
    ids: unique
      .filter(
        ({ character: c }) =>
          matchesQuery(c, query) &&
          matchesFilter({ mastery: byId.get(c.id) ?? null, due: dueIds.has(c.id) }, filter),
      )
      .map((r) => r.character.id),
  };
}

describe("character library in SQL (V3 H-b)", () => {
  it("agrees with the pure rules for every filter and a range of searches", async () => {
    const user = await newUser();
    await write(user, "你", "你");
    await write(user, "好", "我"); // wrong character: needs work
    const later = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
    const queries = [
      "",
      "ni",
      "nǐ",
      "NI3",
      "hao",
      "hǎo",
      "nv",
      "o",
      "good",
      "YOU",
      "我",
      "你好",
      "zz",
      "%",
      "_",
    ];
    for (const now of [new Date(), later])
      for (const filter of LIBRARY_FILTERS)
        for (const q of queries) {
          const expected = await reference(user, q, filter, now);
          const actual = await getCharacterLibrary(prisma, user, {
            query: q,
            filter,
            now,
            pageSize: 500,
          });
          expect({
            q,
            filter,
            total: actual.total,
            ids: actual.characters.map((c) => c.id),
          }).toEqual({ q, filter, total: expected.total, ids: expected.ids });
          expect(actual.matched).toBe(expected.ids.length);
        }
  });

  it("pages through results in curriculum order without gaps or repeats", async () => {
    const user = await newUser();
    const all = await getCharacterLibrary(prisma, user, { pageSize: 500 });
    const pages = [];
    for (let page = 1; page <= Math.ceil(all.matched / 2); page++)
      pages.push(
        ...(await getCharacterLibrary(prisma, user, { page, pageSize: 2 })).characters.map(
          (c) => c.id,
        ),
      );
    expect(pages).toEqual(all.characters.map((c) => c.id));
    // A stale link past the last page falls back to the first page.
    const stale = await getCharacterLibrary(prisma, user, { page: 9999, pageSize: 2 });
    expect(stale.page).toBe(1);
    expect(stale.characters.map((c) => c.id)).toEqual(pages.slice(0, 2));
  });

  it("hides characters of an unpublished curriculum, like LEARNER_VISIBLE_LESSON", async () => {
    const user = await newUser();
    const before = await getCharacterLibrary(prisma, user, { query: "我", pageSize: 500 });
    const mine = before.characters.filter((c) => c.lesson.id !== undefined);
    expect(mine.length).toBeGreaterThan(0);
    await prisma.curriculum.update({ where: { id: curriculumId }, data: { status: "ARCHIVED" } });
    try {
      const expected = await reference(user, "我", "all", new Date());
      const after = await getCharacterLibrary(prisma, user, { query: "我", pageSize: 500 });
      expect(after.characters.map((c) => c.id)).toEqual(expected.ids);
      expect(after.total).toBe(expected.total);
    } finally {
      await prisma.curriculum.update({
        where: { id: curriculumId },
        data: { status: "PUBLISHED" },
      });
    }
  });
});

/** The pre-D-098 in-memory word list, kept here as the reference the SQL must agree with. */
async function wordReference(userId: string, query: string, savedOnly: boolean) {
  const rows = await prisma.lessonVocabulary.findMany({
    where: { lesson: LEARNER_VISIBLE_LESSON },
    orderBy: [
      { lesson: { unit: { level: { level: "asc" } } } },
      { lesson: { unit: { position: "asc" } } },
      { lesson: { position: "asc" } },
      { position: "asc" },
      { lessonId: "asc" },
      { vocabularyId: "asc" },
    ],
    select: {
      lessonId: true,
      vocabulary: { select: { id: true, simplified: true, pinyin: true, meaning: true } },
    },
  });
  const seen = new Set<string>();
  const unique = rows.filter(
    (r) => !seen.has(r.vocabulary.id) && (seen.add(r.vocabulary.id), true),
  );
  const saved = new Set(
    (
      await prisma.savedWord.findMany({
        where: { userId, vocabularyId: { in: unique.map((u) => u.vocabulary.id) } },
        select: { vocabularyId: true },
      })
    ).map((s) => s.vocabularyId),
  );
  return {
    total: unique.length,
    savedCount: saved.size,
    ids: unique
      .filter(
        ({ vocabulary: v }) =>
          (!savedOnly || saved.has(v.id)) &&
          matchesQuery({ hanzi: v.simplified, pinyin: v.pinyin, meaning: v.meaning }, query),
      )
      .map((r) => ({ id: r.vocabulary.id, lessonId: r.lessonId })),
  };
}

describe("word list in SQL (D-098)", () => {
  it("agrees with the in-memory rules for searches, with and without the Saved filter", async () => {
    const user = await newUser();
    const nihao = (await getWordList(prisma, user, { query: "你好", pageSize: 500 })).words.find(
      (w) => w.simplified === "你好",
    )!;
    await prisma.savedWord.create({ data: { userId: user, vocabularyId: nihao.id } });
    const queries = [
      "",
      "ni",
      "nǐ hǎo",
      "NI3HAO3",
      "hao",
      "o",
      "hello",
      "HELLO",
      "I",
      "我",
      "你好",
      "zz",
      "%",
      "_",
    ];
    for (const savedOnly of [false, true])
      for (const q of queries) {
        const expected = await wordReference(user, q, savedOnly);
        const actual = await getWordList(prisma, user, { query: q, savedOnly, pageSize: 500 });
        expect({
          q,
          savedOnly,
          total: actual.total,
          savedCount: actual.savedCount,
          words: actual.words.map((w) => ({ id: w.id, lessonId: w.lesson.id })),
        }).toEqual({
          q,
          savedOnly,
          total: expected.total,
          savedCount: expected.savedCount,
          words: expected.ids,
        });
        expect(actual.matched).toBe(expected.ids.length);
      }
  });

  it("pages through words without gaps or repeats, and a stale page falls back to page 1", async () => {
    const user = await newUser();
    const all = await getWordList(prisma, user, { pageSize: 500 });
    expect(all.matched).toBeGreaterThan(1);
    const pages = [];
    for (let page = 1; page <= Math.ceil(all.matched / 2); page++)
      pages.push(
        ...(await getWordList(prisma, user, { page, pageSize: 2 })).words.map((w) => w.id),
      );
    expect(pages).toEqual(all.words.map((w) => w.id));
    const stale = await getWordList(prisma, user, { page: 9999, pageSize: 2 });
    expect(stale.page).toBe(1);
    expect(stale.words.map((w) => w.id)).toEqual(pages.slice(0, 2));
  });

  it("hides words of an unpublished curriculum and keeps counts on an empty result", async () => {
    const user = await newUser();
    await prisma.curriculum.update({ where: { id: curriculumId }, data: { status: "ARCHIVED" } });
    try {
      const expected = await wordReference(user, "", false);
      const after = await getWordList(prisma, user, { pageSize: 500 });
      expect(after.words.map((w) => w.id)).toEqual(expected.ids.map((e) => e.id));
      const none = await getWordList(prisma, user, { query: "zzzz" });
      expect(none.words).toEqual([]);
      expect(none.total).toBe(expected.total);
      expect(none.savedCount).toBe(0);
    } finally {
      await prisma.curriculum.update({
        where: { id: curriculumId },
        data: { status: "PUBLISHED" },
      });
    }
  });
});
