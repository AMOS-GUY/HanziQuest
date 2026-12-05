/**
 * Character library and writing history (sprint batch A/B/C). Read-only: everything comes from
 * published curriculum data and the learner's own replayed mastery, schedules and attempt
 * results. Nothing here writes progress.
 */
import type { PrismaClient } from "@/generated/prisma/client";
import type { AttemptResult, MasteryLevel, PracticeMode } from "@/generated/prisma/enums";
import { LEARNER_VISIBLE_LESSON } from "@/features/curriculum/visibility";
import {
  matchesFilter,
  matchesQuery,
  needsWork,
  weaknessScore,
  type LibraryFilter,
} from "./library-rules";

export interface LibraryCharacter {
  id: string;
  hanzi: string;
  pinyin: string;
  meaning: string;
  strokeCount: number | null;
  /** First learner-visible lesson that introduces it (curriculum order). */
  lesson: { id: string; title: string };
  level: MasteryLevel | null;
  due: boolean;
  needsWork: boolean;
  recall: { attempts: number; successes: number };
  techniqueNeedsWork: boolean;
}

/**
 * Every character introduced by a lesson the learner can see, in curriculum order, with the
 * learner's own state. The curriculum is small (one HSK 1 starter set), so filtering happens in
 * memory after one query per table; at several thousand characters this should move into SQL.
 */
export async function getCharacterLibrary(
  prisma: PrismaClient,
  userId: string,
  options: { query?: string; filter?: LibraryFilter; now?: Date } = {},
): Promise<{ total: number; characters: LibraryCharacter[] }> {
  const now = options.now ?? new Date();
  const rows = await prisma.lessonCharacter.findMany({
    where: { isNew: true, lesson: LEARNER_VISIBLE_LESSON },
    orderBy: [
      { lesson: { unit: { level: { level: "asc" } } } },
      { lesson: { unit: { position: "asc" } } },
      { lesson: { position: "asc" } },
      { position: "asc" },
    ],
    select: {
      lesson: { select: { id: true, title: true } },
      character: {
        select: {
          id: true,
          hanzi: true,
          pinyin: true,
          pinyinAlternatives: true,
          meaning: true,
          strokeCount: true,
        },
      },
    },
  });
  const seen = new Set<string>();
  const unique = rows.filter((r) => !seen.has(r.character.id) && (seen.add(r.character.id), true));
  const ids = unique.map((r) => r.character.id);

  const [masteries, dueRows] = await Promise.all([
    prisma.characterMastery.findMany({
      where: { userId, characterId: { in: ids } },
      select: {
        characterId: true,
        level: true,
        independentAttempts: true,
        independentSuccesses: true,
        lastTechniqueOk: true,
      },
    }),
    prisma.reviewSchedule.findMany({
      where: { userId, characterId: { in: ids }, dueAt: { lte: now } },
      select: { characterId: true },
    }),
  ]);
  const masteryById = new Map(masteries.map((m) => [m.characterId, m]));
  const dueIds = new Set(dueRows.map((d) => d.characterId));

  const all = unique.map<LibraryCharacter>(({ lesson, character }) => {
    const m = masteryById.get(character.id) ?? null;
    return {
      id: character.id,
      hanzi: character.hanzi,
      pinyin: character.pinyin,
      meaning: character.meaning,
      strokeCount: character.strokeCount,
      lesson,
      level: m?.level ?? null,
      due: dueIds.has(character.id),
      needsWork: needsWork(m),
      recall: {
        attempts: m?.independentAttempts ?? 0,
        successes: m?.independentSuccesses ?? 0,
      },
      techniqueNeedsWork: m?.lastTechniqueOk === false,
    };
  });

  const query = options.query ?? "";
  const filter = options.filter ?? "all";
  const characters = all.filter(
    (c, i) =>
      matchesQuery(unique[i]!.character, query) &&
      matchesFilter({ mastery: masteryById.get(c.id) ?? null, due: c.due }, filter),
  );
  return { total: all.length, characters };
}

/**
 * Up to `limit` characters that need work, weakest first (ties in curriculum order). Only
 * characters from lessons the learner can see.
 */
export async function getPracticeSuggestions(
  prisma: PrismaClient,
  userId: string,
  limit = 5,
  now: Date = new Date(),
): Promise<LibraryCharacter[]> {
  const { characters } = await getCharacterLibrary(prisma, userId, { filter: "needs-work", now });
  const score = (c: LibraryCharacter) =>
    weaknessScore({
      level: c.level ?? "NEW",
      independentAttempts: c.recall.attempts,
      independentSuccesses: c.recall.successes,
      lastTechniqueOk: c.techniqueNeedsWork ? false : null,
    });
  return characters
    .map((c, index) => ({ c, index, s: score(c) }))
    .sort((a, b) => b.s - a.s || a.index - b.index)
    .slice(0, limit)
    .map((x) => x.c);
}

export interface WritingHistoryEntry {
  occurredAt: Date;
  mode: PracticeMode;
  result: AttemptResult;
  score: number | null;
  techniqueOk: boolean | null;
}

export interface WritingHistory {
  mastery: {
    level: MasteryLevel;
    guidedAttempts: number;
    recall: { attempts: number; successes: number };
    technique: { judged: number; clean: number };
    lastPracticedAt: Date | null;
  } | null;
  nextReviewAt: Date | null;
  needsWork: boolean;
  recent: WritingHistoryEntry[];
}

export const HISTORY_LIMIT = 10;

/**
 * The learner's own record for one character: mastery measures kept apart (guided practice,
 * recall, technique), the next review, and the latest counted attempts (preview practice is
 * never stored as a character result, D-085).
 */
export async function getWritingHistory(
  prisma: PrismaClient,
  userId: string,
  characterId: string,
  limit = HISTORY_LIMIT,
): Promise<WritingHistory> {
  const [m, schedule, recent] = await Promise.all([
    prisma.characterMastery.findUnique({
      where: { userId_characterId: { userId, characterId } },
    }),
    prisma.reviewSchedule.findUnique({
      where: { userId_characterId: { userId, characterId } },
      select: { dueAt: true },
    }),
    prisma.attemptCharacterResult.findMany({
      where: { userId, characterId },
      orderBy: [{ occurredAt: "desc" }, { attemptId: "desc" }, { position: "desc" }],
      take: limit,
      select: { occurredAt: true, mode: true, result: true, score: true, techniqueOk: true },
    }),
  ]);
  return {
    mastery: m
      ? {
          level: m.level,
          guidedAttempts: m.guidedAttempts,
          recall: { attempts: m.independentAttempts, successes: m.independentSuccesses },
          technique: { judged: m.techniqueAttempts, clean: m.techniqueClean },
          lastPracticedAt: m.lastPracticedAt,
        }
      : null,
    nextReviewAt: schedule?.dueAt ?? null,
    needsWork: needsWork(m),
    recent,
  };
}

export interface WordListEntry {
  id: string;
  simplified: string;
  pinyin: string;
  meaning: string;
  provisional: boolean;
  lesson: { id: string; title: string };
  /** The learner completed (or tested out of) the lesson that introduces the word. */
  lessonDone: boolean;
  /** On the learner's saved list (D-091). */
  saved: boolean;
}

/**
 * Words from lessons the learner can see, in curriculum order, each once. Search uses the same
 * rules as the character library (any character of the word, toneless pinyin, meaning).
 */
export async function getWordList(
  prisma: PrismaClient,
  userId: string,
  options: { query?: string; savedOnly?: boolean } = {},
): Promise<{ total: number; savedCount: number; words: WordListEntry[] }> {
  const rows = await prisma.lessonVocabulary.findMany({
    where: { lesson: LEARNER_VISIBLE_LESSON },
    orderBy: [
      { lesson: { unit: { level: { level: "asc" } } } },
      { lesson: { unit: { position: "asc" } } },
      { lesson: { position: "asc" } },
      { position: "asc" },
    ],
    select: {
      lesson: { select: { id: true, title: true } },
      vocabulary: {
        select: { id: true, simplified: true, pinyin: true, meaning: true, verification: true },
      },
    },
  });
  const seen = new Set<string>();
  const unique = rows.filter(
    (r) => !seen.has(r.vocabulary.id) && (seen.add(r.vocabulary.id), true),
  );
  const done = new Set(
    (
      await prisma.lessonProgress.findMany({
        where: {
          userId,
          status: { in: ["COMPLETED", "TESTED_OUT"] },
          lessonId: { in: [...new Set(unique.map((u) => u.lesson.id))] },
        },
        select: { lessonId: true },
      })
    ).map((p) => p.lessonId),
  );
  const savedIds = new Set(
    (
      await prisma.savedWord.findMany({
        where: { userId, vocabularyId: { in: unique.map((u) => u.vocabulary.id) } },
        select: { vocabularyId: true },
      })
    ).map((r) => r.vocabularyId),
  );
  const query = options.query ?? "";
  const words = unique
    .filter(
      ({ vocabulary: v }) =>
        (!options.savedOnly || savedIds.has(v.id)) &&
        matchesQuery({ hanzi: v.simplified, pinyin: v.pinyin, meaning: v.meaning }, query),
    )
    .map<WordListEntry>(({ lesson, vocabulary: v }) => ({
      id: v.id,
      simplified: v.simplified,
      pinyin: v.pinyin,
      meaning: v.meaning,
      provisional: v.verification !== "VERIFIED",
      lesson,
      lessonDone: done.has(lesson.id),
      saved: savedIds.has(v.id),
    }));
  return { total: unique.length, savedCount: savedIds.size, words };
}

/** Characters in one "needs work" practice round. */
export const WEAK_ROUND_SIZE = 8;

/**
 * Free-writing exercises for a practice round of the learner's weakest characters, weakest
 * first: one published exercise from a lesson the learner can see per character. Attempts in
 * the round are ordinary sessionless practice (as on a character page), so the existing XP caps
 * and the schedule's "only a due review advances it" rule apply unchanged.
 */
export async function getWeakPracticeExerciseIds(
  prisma: PrismaClient,
  userId: string,
  limit = WEAK_ROUND_SIZE,
  now: Date = new Date(),
): Promise<string[]> {
  const weak = await getPracticeSuggestions(prisma, userId, limit, now);
  if (weak.length === 0) return [];
  const exercises = await prisma.exercise.findMany({
    where: {
      characterId: { in: weak.map((c) => c.id) },
      type: "FREEHAND_WRITING",
      status: "PUBLISHED",
      lessons: { some: { lesson: LEARNER_VISIBLE_LESSON } },
    },
    orderBy: { id: "asc" },
    select: { id: true, characterId: true },
  });
  const byCharacter = new Map<string, string>();
  for (const e of exercises)
    if (e.characterId && !byCharacter.has(e.characterId)) byCharacter.set(e.characterId, e.id);
  return weak.flatMap((c) => (byCharacter.has(c.id) ? [byCharacter.get(c.id)!] : []));
}
