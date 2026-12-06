import { curriculumContentSchema, type CurriculumContent } from "./content-schema";
import type { StrokeData } from "./stroke-data";
import { checkWordReadings } from "./readings";
import { checkSources, type SourceRegister } from "./sources";
import { checkPinyinForm } from "./pinyin-check";
import { parseContentText } from "./json-source";

/** Fields that would carry character decompositions; content files can't (D-106, D-111). */
const DECOMPOSITION_FIELDS = ["components", "decomposition", "decompositions", "parts"];

/** Highest level of each HSK framework. */
const FRAMEWORK_MAX_LEVEL = { HSK_2_0: 6, HSK_3_0: 9, CUSTOM: 9 } as const;

/** Pedagogical limits; exceeding them is a warning, not an error. */
export const CONTENT_LIMITS = {
  newCharactersPerLesson: 8,
  wordsPerLesson: 12,
  meaningLength: 120,
} as const;

export interface ContentIssue {
  severity: "error" | "warning";
  path: string;
  message: string;
}

export interface ContentValidationResult {
  ok: boolean;
  content: CurriculumContent | null;
  issues: ContentIssue[];
  stats: { units: number; lessons: number; words: number; characters: number };
}

/**
 * Counts pinyin syllables by counting vowel nuclei after stripping tone marks.
 * Used as a sanity check that a word's pinyin matches its character count.
 */
export function countPinyinSyllables(pinyin: string): number {
  const normalized = pinyin
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/ü/g, "v")
    .replace(/'/g, " ");
  return normalized
    .split(/\s+/)
    .filter(Boolean)
    .reduce((total, chunk) => total + countChunkSyllables(chunk), 0);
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

/** Greedy segmentation of unspaced pinyin (e.g. "duibuqi") into syllables. Returns 0 if it cannot segment. */
function countChunkSyllables(chunk: string): number {
  const memo = new Map<number, number>();
  const solve = (pos: number): number => {
    if (pos === chunk.length) return 0;
    const cached = memo.get(pos);
    if (cached !== undefined) return cached;
    let best = -1;
    const initials = ["", ...INITIALS];
    for (const initial of initials) {
      if (!chunk.startsWith(initial, pos)) continue;
      for (const final of FINALS) {
        const end = pos + initial.length + final.length;
        if (!chunk.startsWith(final, pos + initial.length)) continue;
        // "er" only stands alone (no initial).
        if (final === "er" && initial !== "") continue;
        const rest = solve(end);
        if (rest >= 0 && (best < 0 || rest + 1 < best)) best = rest + 1;
      }
    }
    memo.set(pos, best);
    return best;
  };
  const result = solve(0);
  return result < 0 ? 0 : result;
}

/**
 * Validates curriculum content before import. Pure: stroke-data lookup is injected
 * so it can be unit tested without the filesystem.
 */
export function validateCurriculumContent(
  input: unknown,
  lookupStrokes: (hanzi: string) => StrokeData | null,
  /** The source register (M14). Imports always pass it; unit fixtures may omit it. */
  register?: SourceRegister,
): ContentValidationResult {
  const issues: ContentIssue[] = [];
  const rawCharacters =
    input && typeof input === "object" ? (input as { characters?: unknown }).characters : null;
  if (rawCharacters && typeof rawCharacters === "object") {
    for (const [hanzi, def] of Object.entries(rawCharacters)) {
      if (!def || typeof def !== "object") continue;
      for (const field of DECOMPOSITION_FIELDS.filter((f) => f in def)) {
        issues.push({
          severity: "error",
          path: `characters.${hanzi}.${field}`,
          message:
            "Content files can't carry character decompositions. They come only from a registered components source, through features/curriculum/components.ts (D-106)",
        });
      }
    }
  }
  const parsed = curriculumContentSchema.safeParse(input);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const path = issue.path.join(".");
      if (issue.code === "unrecognized_keys") {
        for (const key of issue.keys) {
          if (path.startsWith("characters.") && DECOMPOSITION_FIELDS.includes(key)) continue;
          issues.push({
            severity: "error",
            path: path ? `${path}.${key}` : key,
            message: `Unknown field "${key}": check the spelling. Fields the format doesn't have are refused, not ignored`,
          });
        }
        continue;
      }
      issues.push({ severity: "error", path, message: issue.message });
    }
    return {
      ok: false,
      content: null,
      issues,
      stats: { units: 0, lessons: 0, words: 0, characters: 0 },
    };
  }

  const content = parsed.data;
  const c = content.curriculum;
  if (c.verification !== "PROVISIONAL" && (c.licenseStatus === "UNKNOWN" || !c.source.trim())) {
    issues.push({
      severity: "error",
      path: "curriculum.verification",
      message: `Content can't be marked ${c.verification} while its licence or source is unknown`,
    });
  } else if (c.licenseStatus === "UNKNOWN") {
    issues.push({
      severity: "warning",
      path: "curriculum.licenseStatus",
      message: "Licence status is UNKNOWN: confirm you may use this content before publishing",
    });
  }
  if (content.level.level > FRAMEWORK_MAX_LEVEL[c.framework]) {
    issues.push({
      severity: "error",
      path: "level.level",
      message: `${c.framework} has levels 1 to ${FRAMEWORK_MAX_LEVEL[c.framework]}; this file says level ${content.level.level}`,
    });
  }
  /** Level tags that disagree with this file's level: a reviewer decides (never auto-fixed). */
  const editionLevel = (
    editions: { hsk20Level?: number; hsk30Level?: number } | undefined,
  ): number | undefined =>
    c.framework === "HSK_2_0"
      ? editions?.hsk20Level
      : c.framework === "HSK_3_0"
        ? editions?.hsk30Level
        : undefined;
  const checkEditionLevel = (
    path: string,
    editions: { hsk20Level?: number; hsk30Level?: number } | undefined,
  ) => {
    const tagged = editionLevel(editions);
    if (tagged !== undefined && tagged !== content.level.level) {
      issues.push({
        severity: "warning",
        path: `${path}.editions`,
        message: `Tagged ${c.framework} level ${tagged}, but this file is level ${content.level.level}: needs review`,
      });
    }
  };
  /** Pinyin form issues (D-111); true when the text isn't pinyin at all. */
  const checkForm = (path: string, pinyin: string) => {
    const form = checkPinyinForm(pinyin);
    for (const f of form) issues.push({ severity: f.severity, path, message: f.message });
    return form.some((f) => f.message.includes("isn't pinyin"));
  };
  const notNfc = (path: string, text: string) => {
    if (text !== text.normalize("NFC")) {
      issues.push({
        severity: "error",
        path,
        message: `"${text}" uses compatibility or decomposed code points; write it in NFC`,
      });
    }
  };
  const readingsOf = (hanzi: string) => {
    const def = content.characters[hanzi];
    return def ? [def.pinyin, ...(def.alternatives ?? [])] : undefined;
  };
  const introduced = new Set<string>();
  const unitSlugs = new Set<string>();
  const seenWords = new Map<string, string>();
  const usedCharacters = new Set<string>();
  let lessons = 0;
  let words = 0;

  for (const hanzi of Object.keys(content.characters)) {
    if ([...hanzi].length !== 1 || !/^\p{Script=Han}$/u.test(hanzi)) {
      issues.push({
        severity: "error",
        path: `characters.${hanzi}`,
        message: "Character key must be a single Chinese character",
      });
    }
    notNfc(`characters.${hanzi}`, hanzi);
  }

  content.units.forEach((unit, u) => {
    if (unitSlugs.has(unit.slug)) {
      issues.push({
        severity: "error",
        path: `units.${u}.slug`,
        message: `Duplicate unit slug "${unit.slug}"`,
      });
    }
    unitSlugs.add(unit.slug);
    const lessonSlugs = new Set<string>();

    unit.lessons.forEach((lesson, l) => {
      lessons += 1;
      const lessonPath = `units.${u}.lessons.${l}`;
      if (lessonSlugs.has(lesson.slug)) {
        issues.push({
          severity: "error",
          path: `${lessonPath}.slug`,
          message: `Duplicate lesson slug "${lesson.slug}"`,
        });
      }
      lessonSlugs.add(lesson.slug);
      if (lesson.words.length > CONTENT_LIMITS.wordsPerLesson) {
        issues.push({
          severity: "warning",
          path: lessonPath,
          message: `${lesson.words.length} words in one lesson (suggested at most ${CONTENT_LIMITS.wordsPerLesson})`,
        });
      }
      const newHere = new Set(
        lesson.words.flatMap((w) => [...w.simplified]).filter((ch) => !introduced.has(ch)),
      );
      for (const ch of newHere) introduced.add(ch);
      if (newHere.size > CONTENT_LIMITS.newCharactersPerLesson) {
        issues.push({
          severity: "warning",
          path: lessonPath,
          message: `${newHere.size} new characters in one lesson (suggested at most ${CONTENT_LIMITS.newCharactersPerLesson})`,
        });
      }

      lesson.words.forEach((word, w) => {
        words += 1;
        const wordPath = `${lessonPath}.words.${w}`;
        const key = `${word.simplified}|${word.pinyin}`;
        const previous = seenWords.get(key);
        if (previous) {
          issues.push({
            severity: "error",
            path: wordPath,
            message: `Word ${word.simplified} already appears at ${previous}`,
          });
        }
        seenWords.set(key, wordPath);

        const chars = [...word.simplified];
        notNfc(`${wordPath}.simplified`, word.simplified);
        const notPinyin = checkForm(`${wordPath}.pinyin`, word.pinyin);
        checkEditionLevel(wordPath, word.editions);
        const syllables = countPinyinSyllables(word.pinyin);
        if (!notPinyin && syllables !== chars.length) {
          issues.push({
            severity: "error",
            path: `${wordPath}.pinyin`,
            message: `"${word.pinyin}" has ${syllables} syllable(s) but ${word.simplified} has ${chars.length} character(s)`,
          });
        }

        if (syllables === chars.length) {
          for (const r of checkWordReadings(word.simplified, word.pinyin, readingsOf)) {
            issues.push({ severity: "warning", path: `${wordPath}.pinyin`, message: r.message });
          }
        }
        if (word.traditional && [...word.traditional].length !== chars.length) {
          issues.push({
            severity: "error",
            path: `${wordPath}.traditional`,
            message: `Traditional form ${word.traditional} has a different number of characters`,
          });
        } else if (word.traditional) {
          // Each character must agree with its own entry (D-111). Without a recorded traditional
          // form the character is assumed unchanged, so a difference needs a reviewer.
          [...word.traditional].forEach((t, i) => {
            const ch = chars[i]!;
            const recorded = content.characters[ch]?.traditional;
            if (recorded && recorded !== t) {
              issues.push({
                severity: "error",
                path: `${wordPath}.traditional`,
                message: `${word.traditional} writes ${ch} as ${t}, but characters.${ch}.traditional is ${recorded}`,
              });
            } else if (!recorded && t !== ch) {
              issues.push({
                severity: "warning",
                path: `${wordPath}.traditional`,
                message: `${word.traditional} writes ${ch} as ${t}, but ${ch} has no traditional form recorded: needs review`,
              });
            }
          });
        }
        if (word.example) {
          const examplePath = `${wordPath}.example`;
          if (!word.example.zh.includes(word.simplified)) {
            issues.push({
              severity: "warning",
              path: `${examplePath}.zh`,
              message: `The example doesn't contain ${word.simplified}`,
            });
          }
          if (/\d/.test(word.example.pinyin)) {
            issues.push({
              severity: "error",
              path: `${examplePath}.pinyin`,
              message: "Example pinyin must use tone marks, not tone numbers",
            });
          }
        }
        if (word.meaning.length > CONTENT_LIMITS.meaningLength) {
          issues.push({
            severity: "warning",
            path: `${wordPath}.meaning`,
            message: `Meaning is ${word.meaning.length} characters long; keep glosses short`,
          });
        }

        for (const ch of chars) {
          usedCharacters.add(ch);
          if (!content.characters[ch]) {
            issues.push({
              severity: "error",
              path: wordPath,
              message: `Character ${ch} is not defined in "characters"`,
            });
          }
        }
      });
    });
  });

  const byGloss = new Map<string, string[]>();
  for (const [hanzi, def] of Object.entries(content.characters)) {
    const gloss = def.meaning.trim().toLowerCase();
    byGloss.set(gloss, [...(byGloss.get(gloss) ?? []), hanzi]);
    if (def.traditional && [...def.traditional].length !== 1) {
      issues.push({
        severity: "error",
        path: `characters.${hanzi}.traditional`,
        message: "Traditional form must be a single character",
      });
    } else if (def.traditional === hanzi) {
      issues.push({
        severity: "warning",
        path: `characters.${hanzi}.traditional`,
        message: "Traditional form is the same as the simplified one: leave it out",
      });
    }
    checkEditionLevel(`characters.${hanzi}`, def.editions);
    if ((def.alternatives ?? []).includes(def.pinyin)) {
      issues.push({
        severity: "warning",
        path: `characters.${hanzi}.alternatives`,
        message: "Alternative reading repeats the main reading",
      });
    }
    for (const [n, reading] of [def.pinyin, ...(def.alternatives ?? [])].entries()) {
      const readingPath =
        n === 0 ? `characters.${hanzi}.pinyin` : `characters.${hanzi}.alternatives.${n - 1}`;
      if (checkForm(readingPath, reading)) continue;
      if (countPinyinSyllables(reading) !== 1) {
        issues.push({
          severity: "error",
          path: `characters.${hanzi}`,
          message: `"${reading}" is not a single syllable`,
        });
      }
    }
  }
  for (const [gloss, chars] of byGloss) {
    if (chars.length > 1) {
      issues.push({
        severity: "warning",
        path: `characters.${chars.join(",")}`,
        message: `${chars.join(" and ")} share the meaning "${gloss}": check for a copy-paste error, or add a distinguishing note`,
      });
    }
  }

  for (const hanzi of Object.keys(content.characters)) {
    if (!usedCharacters.has(hanzi)) {
      issues.push({
        severity: "warning",
        path: `characters.${hanzi}`,
        message: "Character is defined but not used by any word",
      });
    }
    if (!lookupStrokes(hanzi)) {
      issues.push({
        severity: "warning",
        path: `characters.${hanzi}`,
        message: "No stroke data available; writing exercises will be skipped",
      });
    }
  }

  if (register) issues.push(...checkSources(content, register));

  return {
    ok: !issues.some((i) => i.severity === "error"),
    content,
    issues,
    stats: {
      units: content.units.length,
      lessons,
      words,
      characters: Object.keys(content.characters).length,
    },
  };
}

/**
 * Validates a content file's text (D-111): a JSON syntax error is reported with its line and
 * column, and a key that appears twice in one object is an error (JSON.parse would silently keep
 * only the last). Then the content checks run. Every import path goes through this or
 * `validateCurriculumContent`; neither changes the content.
 */
export function validateCurriculumText(
  text: string,
  lookupStrokes: (hanzi: string) => StrokeData | null,
  register?: SourceRegister,
): ContentValidationResult {
  const parsed = parseContentText(text);
  const sourceIssues: ContentIssue[] = parsed.issues.map((i) => ({ severity: "error", ...i }));
  if (!parsed.ok) {
    return {
      ok: false,
      content: null,
      issues: sourceIssues,
      stats: { units: 0, lessons: 0, words: 0, characters: 0 },
    };
  }
  const result = validateCurriculumContent(parsed.value, lookupStrokes, register);
  return sourceIssues.length
    ? { ...result, ok: false, issues: [...sourceIssues, ...result.issues] }
    : result;
}
