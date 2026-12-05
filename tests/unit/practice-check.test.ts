import { describe, expect, it } from "vitest";
import { buildItems } from "@/features/assessment/practice-check";
import { CHECK_OPTIONS, CHECK_QUESTIONS } from "@/features/assessment/practice-check-rules";

const pool = [
  { id: "c1", hanzi: "你", pinyin: "nǐ", meaning: "you" },
  { id: "c2", hanzi: "好", pinyin: "hǎo", meaning: "good" },
  { id: "c3", hanzi: "我", pinyin: "wǒ", meaning: "I; me" },
  { id: "c4", hanzi: "大", pinyin: "dà", meaning: "big" },
  { id: "c5", hanzi: "小", pinyin: "xiǎo", meaning: "small" },
  { id: "c6", hanzi: "吗", pinyin: "ma", meaning: "question particle" },
  { id: "c7", hanzi: "佳", pinyin: "jiā", meaning: "good" },
];

describe("practice check questions (V3 D)", () => {
  it("asks each character at most once, with the answer among the options", () => {
    for (let run = 0; run < 50; run++) {
      const items = buildItems(pool);
      expect(items.length).toBe(pool.length);
      expect(new Set(items.map((i) => i.characterId)).size).toBe(items.length);
      for (const item of items) {
        if (item.kind === "tone") {
          expect(item.optionIds).toEqual([]);
          expect(item.answer).toBeGreaterThanOrEqual(0);
          expect(item.answer).toBeLessThan(4);
          continue;
        }
        expect(item.optionIds).toHaveLength(CHECK_OPTIONS);
        expect(new Set(item.optionIds).size).toBe(CHECK_OPTIONS);
        expect(item.optionIds[item.answer]).toBe(item.characterId);
      }
    }
  });

  it("never offers a second correct answer", () => {
    for (let run = 0; run < 200; run++)
      for (const item of buildItems(pool)) {
        if (item.kind !== "hanzi" && item.kind !== "meaning") continue;
        const options = item.optionIds.map((id) => pool.find((c) => c.id === id)!);
        // 好 and 佳 both mean "good": the answer's meaning appears once among the options.
        const answer = pool.find((c) => c.id === item.characterId)!;
        expect(options.filter((o) => o.meaning === answer.meaning)).toHaveLength(1);
      }
  });

  it("asks a tone only for one-syllable readings with a tone mark", () => {
    for (let run = 0; run < 200; run++)
      for (const item of buildItems(pool))
        if (item.kind === "tone") expect(item.characterId).not.toBe("c6");
    const tones = buildItems([pool[3]!], 1);
    // Alone in the pool, 大 can only be asked about its tone (no distractors).
    expect(tones).toEqual([{ kind: "tone", characterId: "c4", optionIds: [], answer: 3 }]);
  });

  it("caps the number of questions", () => {
    const big = Array.from({ length: 40 }, (_, i) => ({
      id: `x${i}`,
      hanzi: String.fromCodePoint(0x4e00 + i),
      pinyin: `p${i}`,
      meaning: `m${i}`,
    }));
    expect(buildItems(big)).toHaveLength(CHECK_QUESTIONS);
  });
});
