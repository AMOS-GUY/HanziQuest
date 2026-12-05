import { describe, expect, it } from "vitest";
import { levelForXp, xpForLevel } from "@/features/progress/levels";

describe("learner levels", () => {
  it("follows the curve 0, 50, 150, 300, 500", () => {
    expect([1, 2, 3, 4, 5].map(xpForLevel)).toEqual([0, 50, 150, 300, 500]);
  });

  it("maps XP to a level with progress inside it", () => {
    expect(levelForXp(0)).toEqual({ level: 1, into: 0, span: 50 });
    expect(levelForXp(49)).toEqual({ level: 1, into: 49, span: 50 });
    expect(levelForXp(50)).toEqual({ level: 2, into: 0, span: 100 });
    expect(levelForXp(299)).toEqual({ level: 3, into: 149, span: 150 });
    expect(levelForXp(300).level).toBe(4);
  });

  it("is monotonic and exact at every boundary up to level 200", () => {
    for (let n = 1; n <= 200; n++) {
      expect(levelForXp(xpForLevel(n)).level).toBe(n);
      if (n > 1) expect(levelForXp(xpForLevel(n) - 1).level).toBe(n - 1);
    }
  });

  it("treats bad input as zero", () => {
    expect(levelForXp(-5).level).toBe(1);
    expect(levelForXp(Number.NaN).level).toBe(1);
  });
});
