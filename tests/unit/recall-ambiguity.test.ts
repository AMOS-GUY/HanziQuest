/**
 * D-105: recall prompts and placement options never have two right answers, using only the
 * curriculum's own data.
 */
import { describe, expect, it } from "vitest";
import {
  ambiguityIndex,
  meaningKey,
  meaningPrompt,
  pinyinKey,
  pinyinPrompt,
} from "@/features/curriculum/ambiguity";
import {
  generateQuestions,
  OPTIONS_PER_QUESTION,
  type LevelUnitCharacters,
} from "@/features/assessment/placement";

const he = { simplified: "他", pinyin: "tā", meaning: "he; him" };
const she = { simplified: "她", pinyin: "tā", meaning: "she; her" };
const ni = { simplified: "你", pinyin: "nǐ", meaning: "you" };
const nin = { simplified: "您", pinyin: "nín", meaning: "You " };

describe("ambiguity keys", () => {
  it("keeps tones but ignores case, spaces, apostrophes and hyphens", () => {
    expect(pinyinKey("Xī'ān")).toBe(pinyinKey("xī ān"));
    expect(pinyinKey("tā")).not.toBe(pinyinKey("tà"));
    expect(meaningKey("  You  ")).toBe(meaningKey("you"));
  });
});

describe("recall prompts", () => {
  const index = ambiguityIndex([he, she, ni, nin]);

  it("adds the meaning to a pinyin prompt another word shares", () => {
    expect(pinyinPrompt(he, index)).toEqual({ pinyin: "tā", meaning: "he; him" });
    expect(pinyinPrompt(she, index)).toEqual({ pinyin: "tā", meaning: "she; her" });
  });

  it("adds the pinyin to a meaning prompt another word shares", () => {
    expect(meaningPrompt(ni, index)).toEqual({ meaning: "you", pinyin: "nǐ" });
    expect(meaningPrompt(nin, index)).toEqual({ meaning: "You ", pinyin: "nín" });
  });

  it("leaves unambiguous prompts unchanged", () => {
    expect(pinyinPrompt(ni, index)).toEqual({ pinyin: "nǐ" });
    expect(meaningPrompt(he, index)).toEqual({ meaning: "he; him" });
  });

  it("doesn't count the same word listed twice as ambiguous", () => {
    const twice = ambiguityIndex([he, he]);
    expect(pinyinPrompt(he, twice)).toEqual({ pinyin: "tā" });
  });
});

// The placement generator before D-105, kept to prove plans without repeated meanings are
// unchanged (grading regenerates a plan from the assessment id).
function seededRandom(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h = (h + 0x6d2b79f5) >>> 0;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffle<T>(items: T[], rand: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}
function previousGenerateQuestions(seed: string, units: readonly LevelUnitCharacters[]) {
  const rand = seededRandom(seed);
  const all = units.flatMap((u) => u.characters);
  return units.flatMap((unit) =>
    shuffle(unit.characters, rand)
      .slice(0, 3)
      .map((target) => {
        const distractors = shuffle(
          all.filter((c) => c.id !== target.id && c.meaning !== target.meaning),
          rand,
        ).slice(0, OPTIONS_PER_QUESTION - 1);
        const options = shuffle([target, ...distractors], rand);
        return {
          unitId: unit.unitId,
          characterId: target.id,
          hanzi: target.hanzi,
          options: options.map((o) => o.meaning),
          correctIndex: options.findIndex((o) => o.id === target.id),
        };
      }),
  );
}

const unit = (id: string, chars: [string, string][]): LevelUnitCharacters => ({
  unitId: id,
  characters: chars.map(([hanzi, meaning]) => ({ id: `${id}-${hanzi}`, hanzi, meaning })),
});

describe("placement options", () => {
  it("never repeats a meaning among a question's options", () => {
    const units = [
      unit("u1", [
        ["朋", "friend"],
        ["友", "Friend"],
        ["好", "good"],
        ["人", "person"],
      ]),
      unit("u2", [
        ["大", "big"],
        ["小", "small"],
        ["中", "middle"],
        ["口", "mouth"],
      ]),
    ];
    for (let s = 0; s < 300; s += 1) {
      for (const q of generateQuestions(`seed-${s}`, units)) {
        const keys = q.options.map(meaningKey);
        expect(new Set(keys).size).toBe(keys.length);
        expect(q.options).toHaveLength(OPTIONS_PER_QUESTION);
      }
    }
  });

  it("gives the same plan as before when no two characters share a meaning", () => {
    const units = [
      unit("u1", [
        ["一", "one"],
        ["二", "two"],
        ["三", "three"],
        ["四", "four"],
        ["五", "five"],
      ]),
      unit("u2", [
        ["大", "big"],
        ["小", "small"],
        ["中", "middle"],
        ["口", "mouth"],
      ]),
    ];
    for (let s = 0; s < 300; s += 1)
      expect(generateQuestions(`seed-${s}`, units)).toEqual(
        previousGenerateQuestions(`seed-${s}`, units),
      );
  });
});
