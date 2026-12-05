/**
 * Pure rules for the character library (search, filters and the "needs work" signal). No
 * database access, so they are unit-tested directly and shared by the server pages.
 *
 * Everything here reads the learner's existing mastery record (replayed from
 * `AttemptCharacterResult`); nothing writes mastery or schedules.
 */
import type { MasteryLevel } from "@/generated/prisma/enums";

export const LIBRARY_FILTERS = [
  "all",
  "not-started",
  "learning",
  "familiar",
  "mastered",
  "due",
  "needs-work",
] as const;
export type LibraryFilter = (typeof LIBRARY_FILTERS)[number];

export const LIBRARY_FILTER_LABELS: Record<LibraryFilter, string> = {
  all: "All",
  "not-started": "New",
  learning: "Learning",
  familiar: "Familiar",
  mastered: "Mastered",
  due: "Due for review",
  "needs-work": "Needs work",
};

export function parseLibraryFilter(value: unknown): LibraryFilter {
  return typeof value === "string" && (LIBRARY_FILTERS as readonly string[]).includes(value)
    ? (value as LibraryFilter)
    : "all";
}

/** Longest search query accepted; longer input is cut, never an error. */
export const MAX_QUERY_LENGTH = 40;

/** The learner's record for one character, as the library needs it. */
export interface MasteryFacts {
  level: MasteryLevel;
  independentAttempts: number;
  independentSuccesses: number;
  lastTechniqueOk: boolean | null;
}

/** Recall attempts needed before a low success rate marks a character as needing work. */
export const NEEDS_WORK_MIN_ATTEMPTS = 1;
/** Recall success rate below which a character needs work. */
export const NEEDS_WORK_RECALL_RATE = 0.6;

/**
 * Deterministic "needs work" rule: the learner has written the character from memory at least
 * once and either recalls it less than 60 % of the time, or their latest judged recall had
 * stroke order or direction problems. Mastered characters never need work (MASTERED already
 * requires consecutive clean recalls). Characters never written from memory have no evidence,
 * so they are "not started", not weak.
 */
export function needsWork(m: MasteryFacts | null): boolean {
  if (!m || m.level === "MASTERED") return false;
  if (m.independentAttempts < NEEDS_WORK_MIN_ATTEMPTS) return false;
  const rate = m.independentSuccesses / m.independentAttempts;
  return rate < NEEDS_WORK_RECALL_RATE || m.lastTechniqueOk === false;
}

/**
 * Ordering for practice suggestions: weaker recall first, then technique problems. Higher is
 * weaker. Ties keep curriculum order (the caller sorts stably).
 */
export function weaknessScore(m: MasteryFacts): number {
  const rate = m.independentAttempts > 0 ? m.independentSuccesses / m.independentAttempts : 1;
  return 1 - rate + (m.lastTechniqueOk === false ? 0.25 : 0);
}

/** Lower case, tone marks and ü dots removed: "Nǚ" → "nu". */
export function foldPinyin(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/**
 * Letters only, for comparing pinyin with or without spaces and tone numbers ("ni3 hao3"). "v"
 * is the usual keyboard spelling of ü and never occurs otherwise, so it folds to "u".
 */
export function pinyinKey(text: string): string {
  return foldPinyin(text)
    .replace(/v/g, "u")
    .replace(/[^a-z]/g, "");
}

export function normalizeQuery(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.trim().slice(0, MAX_QUERY_LENGTH);
}

export const HAN = /\p{Script=Han}/u;

export interface Searchable {
  hanzi: string;
  pinyin: string;
  pinyinAlternatives?: readonly string[];
  meaning: string;
}

/**
 * Matches on the character itself (any Han character in the query), pinyin without tones or
 * spaces ("hao", "hǎo", "hao3"), or a word in the English meaning. Case-insensitive.
 */
export function matchesQuery(item: Searchable, query: string): boolean {
  const q = query.trim();
  if (!q) return true;
  if (HAN.test(q)) return [...q].some((ch) => HAN.test(ch) && item.hanzi.includes(ch));
  const key = pinyinKey(q);
  if (key) {
    const readings = [item.pinyin, ...(item.pinyinAlternatives ?? [])].map(pinyinKey);
    if (readings.some((r) => r.includes(key))) return true;
  }
  return item.meaning.toLowerCase().includes(q.toLowerCase());
}

export interface LibraryEntryFacts {
  mastery: MasteryFacts | null;
  due: boolean;
}

export function matchesFilter(entry: LibraryEntryFacts, filter: LibraryFilter): boolean {
  switch (filter) {
    case "all":
      return true;
    case "not-started":
      return !entry.mastery || entry.mastery.level === "NEW";
    case "learning":
      return entry.mastery?.level === "LEARNING";
    case "familiar":
      return entry.mastery?.level === "FAMILIAR";
    case "mastered":
      return entry.mastery?.level === "MASTERED";
    case "due":
      return entry.due;
    case "needs-work":
      return needsWork(entry.mastery);
  }
}
