import { describe, expect, it } from "vitest";
import {
  foldPinyin,
  matchesFilter,
  matchesQuery,
  needsWork,
  normalizeQuery,
  parseLibraryFilter,
  weaknessScore,
  type MasteryFacts,
} from "@/features/learning/library-rules";

const hao = { hanzi: "好", pinyin: "hǎo", pinyinAlternatives: ["hào"], meaning: "good; well" };
const nv = { hanzi: "女", pinyin: "nǚ", meaning: "woman" };

function m(partial: Partial<MasteryFacts>): MasteryFacts {
  return {
    level: "LEARNING",
    independentAttempts: 0,
    independentSuccesses: 0,
    lastTechniqueOk: null,
    ...partial,
  };
}

describe("library search", () => {
  it("folds tone marks and ü", () => {
    expect(foldPinyin("Nǚ")).toBe("nu");
    expect(foldPinyin("hǎo")).toBe("hao");
  });

  it("matches pinyin with or without tones, numbers and spaces", () => {
    for (const q of ["hao", "hǎo", "HAO3", " hao "]) expect(matchesQuery(hao, q)).toBe(true);
    expect(matchesQuery(nv, "nu")).toBe(true);
    expect(matchesQuery(nv, "nv3")).toBe(true);
    expect(matchesQuery(hao, "ni")).toBe(false);
  });

  it("matches the character and English meaning", () => {
    expect(matchesQuery(hao, "好")).toBe(true);
    expect(matchesQuery(hao, "你好")).toBe(true);
    expect(matchesQuery(hao, "你")).toBe(false);
    expect(matchesQuery(hao, "Well")).toBe(true);
    expect(matchesQuery(hao, "")).toBe(true);
  });

  it("bounds and sanitises input", () => {
    expect(normalizeQuery(undefined)).toBe("");
    expect(normalizeQuery(["a"])).toBe("");
    expect(normalizeQuery("x".repeat(100))).toHaveLength(40);
    expect(parseLibraryFilter("needs-work")).toBe("needs-work");
    expect(parseLibraryFilter("drop table")).toBe("all");
    expect(parseLibraryFilter(undefined)).toBe("all");
  });
});

describe("needs work", () => {
  it("needs recall evidence", () => {
    expect(needsWork(null)).toBe(false);
    expect(needsWork(m({ level: "NEW" }))).toBe(false);
  });

  it("flags low recall or a stroke-order problem, never a mastered character", () => {
    expect(needsWork(m({ independentAttempts: 2, independentSuccesses: 1 }))).toBe(true);
    expect(needsWork(m({ independentAttempts: 5, independentSuccesses: 3 }))).toBe(false);
    expect(
      needsWork(m({ independentAttempts: 3, independentSuccesses: 3, lastTechniqueOk: false })),
    ).toBe(true);
    expect(
      needsWork(m({ level: "MASTERED", independentAttempts: 4, independentSuccesses: 1 })),
    ).toBe(false);
  });

  it("orders weaker recall first, then technique", () => {
    const a = weaknessScore(m({ independentAttempts: 4, independentSuccesses: 0 }));
    const b = weaknessScore(m({ independentAttempts: 4, independentSuccesses: 2 }));
    const c = weaknessScore(
      m({ independentAttempts: 4, independentSuccesses: 2, lastTechniqueOk: false }),
    );
    expect(a).toBeGreaterThan(c);
    expect(c).toBeGreaterThan(b);
  });

  it("filters by level, due and needs work", () => {
    const learning = { mastery: m({}), due: true };
    expect(matchesFilter(learning, "learning")).toBe(true);
    expect(matchesFilter(learning, "due")).toBe(true);
    expect(matchesFilter(learning, "mastered")).toBe(false);
    expect(matchesFilter({ mastery: null, due: false }, "not-started")).toBe(true);
    expect(matchesFilter({ mastery: m({ level: "NEW" }), due: false }, "not-started")).toBe(true);
    expect(matchesFilter({ mastery: null, due: false }, "all")).toBe(true);
  });
});
