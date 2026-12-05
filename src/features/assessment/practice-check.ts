/**
 * Practice checks (V3 workstream D, D-096): short multiple-choice quizzes on characters the
 * learner has already reached. Low-stakes self-checks only: not an HSK exam, no certificate, no
 * level claim (D-060), no XP and no effect on mastery or the review schedule.
 *
 * Integrity:
 *  - Questions, options and answers are chosen on the server with a CSPRNG and stored with the
 *    check. The learner's browser gets prompts and option texts only; correct answers are
 *    revealed after submission.
 *  - Submitting is one conditional update (`submittedAt IS NULL`), so a check is scored once.
 *  - Only the owner can read or submit a check; anyone else gets not_found (no IDOR).
 *  - Timing uses the server clock only. A timed check submitted late is still scored and is
 *    marked over time.
 */
import { randomInt } from "node:crypto";
import { z } from "zod";
import type { PrismaClient } from "@/generated/prisma/client";
import { DomainError } from "@/features/administration/services";
import { LEARNER_VISIBLE_LESSON } from "@/features/curriculum/visibility";
import { syllables } from "@/features/pronunciation/tones";
import {
  CHECK_MIN_CHARACTERS,
  CHECK_OPTIONS,
  CHECK_QUESTIONS,
  QUESTION_KINDS,
  TIMED_LIMIT_SECONDS,
  type PublicQuestion,
  type QuestionKind,
} from "./practice-check-rules";

/** An untimed check left open longer than this is replaced when a new one is started. */
const OPEN_CHECK_TTL_MS = 2 * 60 * 60 * 1000;

/** Tone options, always in order 1–4 (neutral-tone characters aren't asked). */
const TONE_OPTIONS = [
  "1st tone (high, level)",
  "2nd tone (rising)",
  "3rd tone (low, dipping)",
  "4th tone (falling)",
];

/** The single tone of a one-syllable reading, or null (several syllables or neutral tone). */
function singleTone(pinyin: string): number | null {
  const list = syllables(pinyin);
  return list.length === 1 && list[0]!.tone !== 5 ? list[0]!.tone : null;
}

/** What is stored per question (server only). */
export interface StoredItem {
  kind: QuestionKind;
  characterId: string;
  /** Character ids of the options, in display order. */
  optionIds: string[];
  answer: number;
}

interface CharacterFacts {
  id: string;
  hanzi: string;
  pinyin: string;
  meaning: string;
}

function shuffle<T>(items: readonly T[]): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

function display(kind: Exclude<QuestionKind, "tone">, c: CharacterFacts) {
  return kind === "meaning" ? c.meaning : kind === "pinyin" ? c.pinyin : c.hanzi;
}

/**
 * Builds questions from a pool. Distractors never share the answer's displayed text (two
 * characters with the same meaning or pinyin would make a question ambiguous). Pure apart from
 * the random source, so it is tested for shape and fairness.
 */
export function buildItems(pool: readonly CharacterFacts[], count = CHECK_QUESTIONS): StoredItem[] {
  const targets = shuffle(pool).slice(0, Math.min(count, pool.length));
  const items: StoredItem[] = [];
  for (const target of targets) {
    const kinds = shuffle(QUESTION_KINDS);
    for (const kind of kinds) {
      if (kind === "tone") {
        const tone = singleTone(target.pinyin);
        if (tone === null) continue;
        items.push({ kind, characterId: target.id, optionIds: [], answer: tone - 1 });
        break;
      }
      const answerText = display(kind, target).trim().toLowerCase();
      const seen = new Set([answerText]);
      const distractors: CharacterFacts[] = [];
      for (const c of shuffle(pool)) {
        if (c.id === target.id) continue;
        // "Which character means X?": a distractor with the same meaning would also be right.
        if (
          kind === "hanzi" &&
          c.meaning.trim().toLowerCase() === target.meaning.trim().toLowerCase()
        )
          continue;
        const text = display(kind, c).trim().toLowerCase();
        if (seen.has(text)) continue;
        seen.add(text);
        distractors.push(c);
        if (distractors.length === CHECK_OPTIONS - 1) break;
      }
      if (distractors.length < CHECK_OPTIONS - 1) continue;
      const options = shuffle([target, ...distractors]);
      items.push({
        kind,
        characterId: target.id,
        optionIds: options.map((o) => o.id),
        answer: options.findIndex((o) => o.id === target.id),
      });
      break;
    }
  }
  return items;
}

function toPublic(item: StoredItem, byId: Map<string, CharacterFacts>): PublicQuestion {
  const target = byId.get(item.characterId)!;
  const promptKind: "hanzi" | "meaning" = item.kind === "hanzi" ? "meaning" : "hanzi";
  if (item.kind === "tone")
    return {
      kind: item.kind,
      prompt: target.hanzi,
      promptIsHanzi: true,
      options: TONE_OPTIONS.map((text) => ({ text, isHanzi: false })),
    };
  const kind = item.kind;
  return {
    kind: item.kind,
    prompt: promptKind === "hanzi" ? target.hanzi : target.meaning,
    promptIsHanzi: promptKind === "hanzi",
    options: item.optionIds.map((id) => ({
      text: display(kind, byId.get(id)!),
      isHanzi: item.kind === "hanzi",
    })),
  };
}

/** Characters introduced by visible lessons the learner has completed or tested out of. */
async function reachedCharacters(prisma: PrismaClient, userId: string) {
  const rows = await prisma.lessonCharacter.findMany({
    where: {
      isNew: true,
      lesson: {
        ...LEARNER_VISIBLE_LESSON,
        progress: { some: { userId, status: { in: ["COMPLETED", "TESTED_OUT"] } } },
      },
    },
    select: { character: { select: { id: true, hanzi: true, pinyin: true, meaning: true } } },
  });
  const byId = new Map(rows.map((r) => [r.character.id, r.character]));
  return [...byId.values()];
}

export async function countReachedCharacters(prisma: PrismaClient, userId: string) {
  return (await reachedCharacters(prisma, userId)).length;
}

async function characterMap(prisma: PrismaClient, items: StoredItem[]) {
  const ids = [...new Set(items.flatMap((i) => [i.characterId, ...i.optionIds]))];
  const chars = await prisma.character.findMany({
    where: { id: { in: ids } },
    select: { id: true, hanzi: true, pinyin: true, meaning: true },
  });
  return new Map(chars.map((c) => [c.id, c]));
}

const storedItems = z.array(
  z.object({
    kind: z.enum(QUESTION_KINDS),
    characterId: z.string(),
    optionIds: z.array(z.string()),
    answer: z.number().int(),
  }),
);

export interface OpenCheck {
  id: string;
  timed: boolean;
  createdAt: Date;
  /** Seconds left on the server clock (timed checks only). */
  secondsLeft: number | null;
  questions: PublicQuestion[];
}

/**
 * Starts a check, or returns the learner's open one (so reloading or double-clicking doesn't
 * create duplicates). Refused until the learner has reached enough characters.
 */
export async function startPracticeCheck(
  prisma: PrismaClient,
  userId: string,
  options: { timed: boolean; now?: Date },
): Promise<OpenCheck> {
  const now = options.now ?? new Date();
  const open = await prisma.practiceCheck.findFirst({
    where: {
      userId,
      submittedAt: null,
      createdAt: { gte: new Date(now.getTime() - OPEN_CHECK_TTL_MS) },
    },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  if (open) return getOpenCheck(prisma, userId, open.id, now);
  const pool = await reachedCharacters(prisma, userId);
  if (pool.length < CHECK_MIN_CHARACTERS)
    throw new DomainError(
      "conflict",
      `Finish a lesson first: a check needs at least ${CHECK_MIN_CHARACTERS} characters you have learned.`,
    );
  const items = buildItems(pool);
  const check = await prisma.practiceCheck.create({
    data: { userId, timed: options.timed, items: items as never, total: items.length },
    select: { id: true },
  });
  return getOpenCheck(prisma, userId, check.id, now);
}

export async function getOpenCheck(
  prisma: PrismaClient,
  userId: string,
  checkId: string,
  now: Date = new Date(),
): Promise<OpenCheck> {
  const check = await prisma.practiceCheck.findFirst({
    where: { id: checkId, userId, submittedAt: null },
  });
  if (!check) throw new DomainError("not_found", "Practice check not found.");
  const items = storedItems.parse(check.items);
  const byId = await characterMap(prisma, items);
  // A character removed since the check started: drop that question rather than fail.
  const usable = items.filter(
    (i) => byId.has(i.characterId) && i.optionIds.every((id) => byId.has(id)),
  );
  return {
    id: check.id,
    timed: check.timed,
    createdAt: check.createdAt,
    secondsLeft: check.timed
      ? Math.max(
          0,
          TIMED_LIMIT_SECONDS - Math.floor((now.getTime() - check.createdAt.getTime()) / 1000),
        )
      : null,
    questions: usable.map((i) => toPublic(i, byId)),
  };
}

export const submissionSchema = z.object({
  checkId: z.string().min(1).max(64),
  /** Chosen option index per question, null when unanswered. */
  answers: z
    .array(
      z
        .number()
        .int()
        .min(0)
        .max(CHECK_OPTIONS - 1)
        .nullable(),
    )
    .max(CHECK_QUESTIONS),
});

export interface CheckResultItem {
  kind: QuestionKind;
  hanzi: string;
  prompt: string;
  chosen: string | null;
  correctAnswer: string;
  correct: boolean;
}

export interface CheckResult {
  id: string;
  timed: boolean;
  overTime: boolean;
  correct: number;
  total: number;
  submittedAt: Date;
  items: CheckResultItem[];
  /** Per question kind: correct / asked. */
  byKind: { kind: QuestionKind; correct: number; total: number }[];
}

export async function submitPracticeCheck(
  prisma: PrismaClient,
  userId: string,
  raw: unknown,
  now: Date = new Date(),
): Promise<CheckResult> {
  const { checkId, answers } = submissionSchema.parse(raw);
  const check = await prisma.practiceCheck.findFirst({ where: { id: checkId, userId } });
  if (!check) throw new DomainError("not_found", "Practice check not found.");
  if (check.submittedAt) return getCheckResult(prisma, userId, checkId);
  const items = storedItems.parse(check.items);
  const byId = await characterMap(prisma, items);
  const usable = items.filter(
    (i) => byId.has(i.characterId) && i.optionIds.every((id) => byId.has(id)),
  );
  const correct = usable.filter((item, i) => answers[i] === item.answer).length;
  const overTime =
    check.timed && now.getTime() - check.createdAt.getTime() > TIMED_LIMIT_SECONDS * 1000;
  // Scored once: a second submit (double click, retry) updates nothing and reads the result.
  await prisma.practiceCheck.updateMany({
    where: { id: checkId, userId, submittedAt: null },
    data: {
      submittedAt: now,
      answers: usable.map((_, i) => answers[i] ?? null),
      correct,
      total: usable.length,
      overTime,
    },
  });
  return getCheckResult(prisma, userId, checkId);
}

export async function getCheckResult(
  prisma: PrismaClient,
  userId: string,
  checkId: string,
): Promise<CheckResult> {
  const check = await prisma.practiceCheck.findFirst({
    where: { id: checkId, userId, submittedAt: { not: null } },
  });
  if (!check) throw new DomainError("not_found", "Practice check not found.");
  const items = storedItems.parse(check.items);
  const byId = await characterMap(prisma, items);
  const usable = items.filter(
    (i) => byId.has(i.characterId) && i.optionIds.every((id) => byId.has(id)),
  );
  const answers = z.array(z.number().int().nullable()).parse(check.answers ?? []);
  const result = usable.map((item, i) => {
    const q = toPublic(item, byId);
    const chosen = answers[i] ?? null;
    return {
      kind: item.kind,
      hanzi: byId.get(item.characterId)!.hanzi,
      prompt: q.prompt,
      chosen: chosen === null ? null : (q.options[chosen]?.text ?? null),
      correctAnswer: q.options[item.answer]!.text,
      correct: chosen === item.answer,
    };
  });
  return {
    id: check.id,
    timed: check.timed,
    overTime: check.overTime,
    correct: check.correct ?? 0,
    total: check.total,
    submittedAt: check.submittedAt!,
    items: result,
    byKind: QUESTION_KINDS.map((kind) => ({
      kind,
      correct: result.filter((r) => r.kind === kind && r.correct).length,
      total: result.filter((r) => r.kind === kind).length,
    })).filter((k) => k.total > 0),
  };
}

export async function listPracticeChecks(prisma: PrismaClient, userId: string, take = 10) {
  return prisma.practiceCheck.findMany({
    where: { userId, submittedAt: { not: null } },
    orderBy: { submittedAt: "desc" },
    take,
    select: {
      id: true,
      timed: true,
      overTime: true,
      correct: true,
      total: true,
      submittedAt: true,
    },
  });
}
