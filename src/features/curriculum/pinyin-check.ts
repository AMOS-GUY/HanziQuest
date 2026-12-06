/**
 * Pinyin form checks (D-111). Pure and deterministic: they check how pinyin is written (syllable
 * shapes and tone-mark placement), never which reading is right. Readings are for a reviewer.
 */

/** Toned vowel → [plain vowel, tone 1-4]. `v` stands for ü. */
const TONED: Record<string, [string, number]> = {};
for (const [base, marks] of [
  ["a", "āáǎà"],
  ["e", "ēéěè"],
  ["i", "īíǐì"],
  ["o", "ōóǒò"],
  ["u", "ūúǔù"],
  ["v", "ǖǘǚǜ"],
] as const) {
  [...marks].forEach((m, i) => (TONED[m] = [base, i + 1]));
}

const INITIALS = [
  "zh",
  "ch",
  "sh",
  "b",
  "p",
  "m",
  "f",
  "d",
  "t",
  "n",
  "l",
  "g",
  "k",
  "h",
  "j",
  "q",
  "x",
  "r",
  "z",
  "c",
  "s",
  "y",
  "w",
];
const FINALS = [
  "iang",
  "iong",
  "uang",
  "ueng",
  "ang",
  "eng",
  "ing",
  "ong",
  "ian",
  "iao",
  "uai",
  "uan",
  "van",
  "ai",
  "ei",
  "ao",
  "ou",
  "an",
  "en",
  "in",
  "un",
  "vn",
  "ia",
  "ie",
  "iu",
  "ua",
  "uo",
  "ui",
  "ue",
  "ve",
  "er",
  "a",
  "o",
  "e",
  "i",
  "u",
  "v",
];

interface Letter {
  base: string;
  tone: number;
}

function letters(chunk: string): Letter[] {
  return [...chunk.normalize("NFC").toLowerCase()].map((ch) => {
    const toned = TONED[ch];
    if (toned) return { base: toned[0], tone: toned[1] };
    return { base: ch === "ü" ? "v" : ch, tone: 0 };
  });
}

/**
 * Splits unspaced pinyin into the fewest syllables (e.g. "duìbuqǐ" → duì|bu|qǐ). Returns the
 * syllable lengths, or null when the text isn't made of pinyin syllables.
 */
function segment(base: string): number[] | null {
  const memo = new Map<number, number[] | null>();
  const solve = (pos: number): number[] | null => {
    if (pos === base.length) return [];
    if (memo.has(pos)) return memo.get(pos)!;
    let best: number[] | null = null;
    for (const initial of ["", ...INITIALS]) {
      if (!base.startsWith(initial, pos)) continue;
      for (const final of FINALS) {
        if (!base.startsWith(final, pos + initial.length)) continue;
        // "er" only stands alone (no initial).
        if (final === "er" && initial !== "") continue;
        const len = initial.length + final.length;
        const rest = solve(pos + len);
        if (rest && (!best || rest.length + 1 < best.length)) best = [len, ...rest];
      }
    }
    memo.set(pos, best);
    return best;
  };
  return solve(0);
}

/** Where the tone mark belongs: on a or e; on o in "ou"; otherwise on the last vowel. */
export function toneVowelIndex(syllable: string): number {
  const a = syllable.search(/[ae]/);
  if (a >= 0) return a;
  const ou = syllable.indexOf("ou");
  if (ou >= 0) return ou;
  for (let i = syllable.length - 1; i >= 0; i -= 1) if ("iouv".includes(syllable[i]!)) return i;
  return -1;
}

export interface PinyinFormIssue {
  severity: "error" | "warning";
  message: string;
}

/** The syllables of a pinyin string (null when part of it isn't pinyin). */
export function pinyinSyllables(pinyin: string): string[] | null {
  const out: string[] = [];
  for (const chunk of pinyin.replace(/['’]/g, " ").split(/\s+/).filter(Boolean)) {
    const ls = letters(chunk);
    const lengths = segment(ls.map((l) => l.base).join(""));
    if (!lengths) return null;
    let pos = 0;
    for (const len of lengths) {
      out.push([...chunk.normalize("NFC")].slice(pos, pos + len).join(""));
      pos += len;
    }
  }
  return out;
}

/**
 * Form problems in a pinyin string: text that isn't pinyin (error), two tone marks in one
 * syllable (error), a tone mark on the wrong vowel (warning: the standard rule says where it
 * goes; a reviewer confirms).
 */
export function checkPinyinForm(pinyin: string): PinyinFormIssue[] {
  const issues: PinyinFormIssue[] = [];
  const syllables = pinyinSyllables(pinyin);
  if (!syllables) {
    return [{ severity: "error", message: `"${pinyin}" contains text that isn't pinyin` }];
  }
  for (const syllable of syllables) {
    const ls = letters(syllable);
    const toned = ls.map((l, i) => (l.tone ? i : -1)).filter((i) => i >= 0);
    if (toned.length > 1) {
      issues.push({
        severity: "error",
        message: `"${syllable}" in "${pinyin}" has more than one tone mark`,
      });
      continue;
    }
    if (toned.length === 1) {
      const expected = toneVowelIndex(ls.map((l) => l.base).join(""));
      if (expected !== toned[0]) {
        issues.push({
          severity: "warning",
          message: `The tone mark in "${syllable}" (in "${pinyin}") isn't on the vowel the standard rule puts it on`,
        });
      }
    }
  }
  return issues;
}
