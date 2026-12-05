import { describe, expect, it } from "vitest";
import {
  isRepeatedMistake,
  REPEATED_MISTAKE_LAPSES,
  reviewPriority,
  sortByPriority,
  type DueFacts,
} from "@/features/review/priority";
import { reviewAdvice, reviewStreak } from "@/features/review/insights";

const NOW = new Date("2026-12-05T12:00:00Z");
const DAY = 86_400_000;

function card(id: string, over: Partial<DueFacts> = {}): DueFacts {
  return {
    characterId: id,
    dueAt: new Date(NOW.getTime() - DAY),
    intervalDays: 3,
    lapses: 0,
    independentAttempts: 4,
    independentSuccesses: 4,
    lastTechniqueOk: true,
    ...over,
  };
}

describe("review priority (V3 A)", () => {
  it("puts cards that are late relative to their interval first", () => {
    const short = card("short", { intervalDays: 1, dueAt: new Date(NOW.getTime() - 2 * DAY) });
    const long = card("long", { intervalDays: 30, dueAt: new Date(NOW.getTime() - 2 * DAY) });
    expect(sortByPriority([long, short], NOW).map((c) => c.characterId)).toEqual(["short", "long"]);
  });

  it("caps lateness, so a long break doesn't bury weak characters", () => {
    const ancient = card("ancient", { intervalDays: 1, dueAt: new Date(NOW.getTime() - 90 * DAY) });
    expect(reviewPriority(ancient, NOW)).toBe(3);
  });

  it("brings weak recall, repeated mistakes and technique faults forward", () => {
    const base = card("base");
    const weak = card("weak", { independentSuccesses: 1 });
    const leech = card("leech", { lapses: REPEATED_MISTAKE_LAPSES });
    const fault = card("fault", { lastTechniqueOk: false });
    const order = sortByPriority([base, fault, leech, weak], NOW).map((c) => c.characterId);
    expect(order).toEqual(["weak", "leech", "fault", "base"]);
    expect(isRepeatedMistake(leech)).toBe(true);
    expect(isRepeatedMistake(base)).toBe(false);
  });

  it("is deterministic: equal priority falls back to due time, then id", () => {
    const a = card("a");
    const b = card("b");
    const earlier = card("c", { dueAt: new Date(NOW.getTime() - DAY - 1) });
    // c is very slightly later relative to its interval as well, so it leads.
    expect(sortByPriority([b, a, earlier], NOW).map((c) => c.characterId)).toEqual(["c", "a", "b"]);
    expect(sortByPriority([a, b], NOW)).toEqual(sortByPriority([b, a], NOW));
  });

  it("never reads a future due date as late", () => {
    expect(reviewPriority(card("f", { dueAt: new Date(NOW.getTime() + DAY) }), NOW)).toBe(0);
  });
});

describe("review streak and advice", () => {
  it("counts consecutive review days ending today or yesterday", () => {
    expect(reviewStreak(new Set(["2026-12-05", "2026-12-04", "2026-12-02"]), "2026-12-05")).toBe(2);
    expect(reviewStreak(new Set(["2026-12-04", "2026-12-03"]), "2026-12-05")).toBe(2);
    expect(reviewStreak(new Set(["2026-12-03"]), "2026-12-05")).toBe(0);
    expect(reviewStreak(new Set(), "2026-12-05")).toBe(0);
  });

  it("gives one suggestion from the queue shape", () => {
    const base = { dueNow: 0, overdueLong: 0, repeatedMistakes: 0, batchSize: 12 };
    expect(reviewAdvice(base)).toBeNull();
    expect(reviewAdvice({ ...base, repeatedMistakes: 2 })).toMatch(/Tracing/);
    expect(reviewAdvice({ ...base, dueNow: 40, overdueLong: 40 })).toMatch(/backlog/);
    expect(reviewAdvice({ ...base, dueNow: 5, overdueLong: 2 })).toMatch(/late/);
    expect(reviewAdvice({ ...base, dueNow: 5 })).toBeNull();
  });
});
