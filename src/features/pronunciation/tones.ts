/**
 * Tones from pinyin (V3 workstream C). Pure: reads the tone marks already in the curriculum's
 * pinyin, so it adds no content. Contours are the standard five-level pitch values of Mandarin
 * citation tones (1: 55, 2: 35, 3: 214, 4: 51); neutral tone has no fixed contour. Tone sandhi
 * (e.g. 3+3 → 2+3, 不 and 一) is not applied: the display shows each syllable's citation tone,
 * and says so.
 */

export type Tone = 1 | 2 | 3 | 4 | 5;

const MARKS: Record<string, Tone> = {
  "̄": 1, // macron ā
  "́": 2, // acute á
  "̌": 3, // caron ǎ
  "̀": 4, // grave à
};

export interface Syllable {
  text: string;
  tone: Tone;
}

/** Splits pinyin on spaces and apostrophes and reads each syllable's tone mark or digit. */
export function syllables(pinyin: string): Syllable[] {
  return pinyin
    .trim()
    .split(/[\s'’·-]+/)
    .filter(Boolean)
    .map((text) => ({ text, tone: toneOf(text) }));
}

export function toneOf(syllable: string): Tone {
  const digit = /([1-5])$/.exec(syllable);
  if (digit) return Number(digit[1]) as Tone;
  for (const ch of syllable.normalize("NFD")) {
    const tone = MARKS[ch];
    if (tone) return tone;
  }
  return 5;
}

/** Five-level pitch contour (1 low … 5 high); null for the neutral tone. */
export const CONTOURS: Record<Tone, readonly number[] | null> = {
  1: [5, 5],
  2: [3, 5],
  3: [2, 1, 4],
  4: [5, 1],
  5: null,
};

export const TONE_NAMES: Record<Tone, string> = {
  1: "first tone (high, level)",
  2: "second tone (rising)",
  3: "third tone (low, dipping)",
  4: "fourth tone (falling)",
  5: "neutral tone (light)",
};
