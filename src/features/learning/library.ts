/**
 * Character library and writing history (sprint batch A/B/C). Read-only: everything comes from
 * published curriculum data and the learner's own replayed mastery, schedules and attempt
 * results. Nothing here writes progress.
 */
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { AttemptResult, MasteryLevel, PracticeMode } from "@/generated/prisma/enums";
import { LEARNER_VISIBLE_LESSON } from "@/features/curriculum/visibility";
import {
  HAN,
  matchesQuery,
  NEEDS_WORK_MIN_ATTEMPTS,
  NEEDS_WORK_RECALL_RATE,
  needsWork,
  pinyinKey,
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

/** Characters per library page. */
export const LIBRARY_PAGE_SIZE = 60;

export interface LibraryPage {
  /** Characters the learner can see, before search and filter. */
  total: number;
  /** Characters matching the search and filter (all pages). */
  matched: number;
  page: number;
  pageCount: number;
  characters: LibraryCharacter[];
}

const TONED = "āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüĀÁǍÀĒÉĚÈĪÍǏÌŌÓǑÒŪÚǓÙǕǗǙǛÜ";
const PLAIN = "aaaaeeeeiiiioooouuuuuuuuuAAAAEEEEIIIIOOOOUUUUUUUUU";

/** SQL twin of `pinyinKey` (library-rules.ts): tone marks and ü dots off, v → u, letters only. */
function sqlPinyinKey(column: Prisma.Sql) {
  return Prisma.sql`regexp_replace(replace(lower(translate(${column}, ${TONED}, ${PLAIN})), 'v', 'u'), '[^a-z]', '', 'g')`;
}

/** SQL twin of `matchesQuery`. Search terms are bound parameters and compared literally. */
function searchCondition(query: string): Prisma.Sql {
  const q = query.trim();
  if (!q) return Prisma.sql`TRUE`;
  const han = [...q].filter((ch) => HAN.test(ch));
  if (han.length > 0)
    return Prisma.sql`EXISTS (SELECT 1 FROM unnest(${han}::text[]) AS h(ch) WHERE strpos(c.hanzi, h.ch) > 0)`;
  const key = pinyinKey(q);
  const meaning = Prisma.sql`strpos(lower(c.meaning), ${q.toLowerCase()}) > 0`;
  if (!key) return meaning;
  return Prisma.sql`(
    strpos(${sqlPinyinKey(Prisma.sql`c.pinyin`)}, ${key}) > 0
    OR EXISTS (SELECT 1 FROM unnest(c."pinyinAlternatives") AS a(p) WHERE strpos(${sqlPinyinKey(Prisma.sql`a.p`)}, ${key}) > 0)
    OR ${meaning}
  )`;
}

/** SQL twin of `matchesFilter` and `needsWork` (D-090). Fixed fragments only. */
function filterCondition(filter: LibraryFilter): Prisma.Sql {
  switch (filter) {
    case "all":
      return Prisma.sql`TRUE`;
    case "not-started":
      return Prisma.sql`(m.level IS NULL OR m.level = 'NEW')`;
    case "learning":
      return Prisma.sql`m.level = 'LEARNING'`;
    case "familiar":
      return Prisma.sql`m.level = 'FAMILIAR'`;
    case "mastered":
      return Prisma.sql`m.level = 'MASTERED'`;
    case "due":
      return Prisma.sql`m.due`;
    case "needs-work":
      return Prisma.sql`(m.level IS NOT NULL AND m.level <> 'MASTERED'
        AND m."independentAttempts" >= ${NEEDS_WORK_MIN_ATTEMPTS}
        AND (m."independentSuccesses"::float8 / m."independentAttempts" < ${NEEDS_WORK_RECALL_RATE}
             OR m."lastTechniqueOk" = false))`;
  }
}

interface LibraryRow {
  id: string;
  hanzi: string;
  pinyin: string;
  meaning: string;
  strokeCount: number | null;
  lessonId: string;
  lessonTitle: string;
  level: MasteryLevel | null;
  independentAttempts: number | null;
  independentSuccesses: number | null;
  lastTechniqueOk: boolean | null;
  due: boolean;
  matched: bigint;
  total: bigint;
}

/**
 * Every character introduced by a lesson the learner can see, in curriculum order (the first
 * visible lesson that introduces it), with the learner's own state. Search, status filters,
 * ordering and pagination run in one SQL statement (V3 H-b), so only one page leaves the
 * database. The visibility joins mirror `LEARNER_VISIBLE_LESSON`; an integration test checks
 * they agree, and that results equal the pure rules in library-rules.ts.
 */
export async function getCharacterLibrary(
  prisma: PrismaClient,
  userId: string,
  options: {
    query?: string;
    filter?: LibraryFilter;
    now?: Date;
    page?: number;
    pageSize?: number;
    order?: "curriculum" | "weakness";
  } = {},
): Promise<LibraryPage> {
  const now = options.now ?? new Date();
  const pageSize = Math.min(Math.max(Math.trunc(options.pageSize ?? LIBRARY_PAGE_SIZE), 1), 500);
  const page = Math.max(1, Math.trunc(options.page ?? 1) || 1);
  const order =
    options.order === "weakness"
      ? Prisma.sql`(1 - COALESCE(m."independentSuccesses"::float8 / NULLIF(m."independentAttempts", 0), 1)
          + CASE WHEN m."lastTechniqueOk" = false THEN 0.25 ELSE 0 END) DESC, m.lvl, m.upos, m.lpos, m.cpos, m."lessonId", m.id`
      : Prisma.sql`m.lvl, m.upos, m.lpos, m.cpos, m."lessonId", m.id`;

  const rows = await prisma.$queryRaw<LibraryRow[]>`
    WITH visible AS (
      SELECT DISTINCT ON (lc."characterId")
        lc."characterId" AS id, l.id AS "lessonId", l.title AS "lessonTitle",
        hl.level AS lvl, u.position AS upos, l.position AS lpos, lc.position AS cpos
      FROM "LessonCharacter" lc
      JOIN "Lesson" l ON l.id = lc."lessonId" AND l.status = 'PUBLISHED'
      JOIN "Unit" u ON u.id = l."unitId"
      JOIN "HSKLevel" hl ON hl.id = u."levelId"
      JOIN "Curriculum" cu ON cu.id = hl."curriculumId" AND cu.status = 'PUBLISHED'
      WHERE lc."isNew"
      ORDER BY lc."characterId", hl.level, u.position, l.position, lc.position, l.id
    ),
    joined AS (
      SELECT v.*, c.hanzi, c.pinyin, c.meaning, c."strokeCount",
        m.level, m."independentAttempts", m."independentSuccesses", m."lastTechniqueOk",
        (s."dueAt" IS NOT NULL AND s."dueAt" <= ${now}) AS due
      FROM visible v
      JOIN "Character" c ON c.id = v.id
      LEFT JOIN "CharacterMastery" m ON m."characterId" = v.id AND m."userId" = ${userId}
      LEFT JOIN "ReviewSchedule" s ON s."characterId" = v.id AND s."userId" = ${userId}
      WHERE ${searchCondition(options.query ?? "")}
    )
    SELECT m.id, m.hanzi, m.pinyin, m.meaning, m."strokeCount", m."lessonId", m."lessonTitle",
      m.level::text AS level, m."independentAttempts", m."independentSuccesses",
      m."lastTechniqueOk", m.due,
      count(*) OVER () AS matched, (SELECT count(*) FROM visible) AS total
    FROM joined m
    WHERE ${filterCondition(options.filter ?? "all")}
    ORDER BY ${order}
    LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`;

  // Past the last page (a stale link): show the first page instead of "nothing matches".
  if (rows.length === 0 && page > 1)
    return getCharacterLibrary(prisma, userId, { ...options, page: 1 });
  const matched = rows[0] ? Number(rows[0].matched) : 0;
  const total = rows[0] ? Number(rows[0].total) : await countVisibleCharacters(prisma);
  return {
    total,
    matched,
    page,
    pageCount: Math.max(1, Math.ceil(matched / pageSize)),
    characters: rows.map((r) => {
      const m =
        r.level === null
          ? null
          : {
              level: r.level,
              independentAttempts: r.independentAttempts ?? 0,
              independentSuccesses: r.independentSuccesses ?? 0,
              lastTechniqueOk: r.lastTechniqueOk,
            };
      return {
        id: r.id,
        hanzi: r.hanzi,
        pinyin: r.pinyin,
        meaning: r.meaning,
        strokeCount: r.strokeCount,
        lesson: { id: r.lessonId, title: r.lessonTitle },
        level: r.level,
        due: r.due,
        needsWork: needsWork(m),
        recall: { attempts: m?.independentAttempts ?? 0, successes: m?.independentSuccesses ?? 0 },
        techniqueNeedsWork: r.lastTechniqueOk === false,
      };
    }),
  };
}

/** Characters introduced by visible lessons (for an empty result page). */
async function countVisibleCharacters(prisma: PrismaClient) {
  const rows = await prisma.lessonCharacter.findMany({
    where: { isNew: true, lesson: LEARNER_VISIBLE_LESSON },
    distinct: ["characterId"],
    select: { characterId: true },
  });
  return rows.length;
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
  const { characters } = await getCharacterLibrary(prisma, userId, {
    filter: "needs-work",
    order: "weakness",
    pageSize: limit,
    now,
  });
  return characters;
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
