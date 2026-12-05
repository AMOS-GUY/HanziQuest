/**
 * Practice check constants and types shared by the server and the browser (V3 D). No database
 * or crypto imports, so client components can use it.
 */
export const CHECK_QUESTIONS = 10;
export const CHECK_OPTIONS = 4;
/** Fewest reached characters for a check: one answer plus three distractors. */
export const CHECK_MIN_CHARACTERS = CHECK_OPTIONS;
/** Time limit of a timed check, in seconds (server clock). */
export const TIMED_LIMIT_SECONDS = 120;

export const QUESTION_KINDS = ["meaning", "pinyin", "hanzi", "tone"] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];

export const QUESTION_KIND_LABELS: Record<QuestionKind, string> = {
  meaning: "Meaning of a character",
  pinyin: "Pinyin of a character",
  hanzi: "Character for a meaning",
  tone: "Tone of a character",
};

/** What the browser sees before submitting: no answers, no character ids. */
export interface PublicQuestion {
  kind: QuestionKind;
  prompt: string;
  promptIsHanzi: boolean;
  options: { text: string; isHanzi: boolean }[];
}
