import { describe, expect, it } from "vitest";
import { buildCalendar, CALENDAR_WEEKS, mondayIndex } from "@/features/progress/learner-stats";

describe("activity calendar", () => {
  it("knows Monday-first weekdays", () => {
    expect(mondayIndex("2026-12-07")).toBe(0); // Monday
    expect(mondayIndex("2026-12-05")).toBe(5); // Saturday
    expect(mondayIndex("2026-12-06")).toBe(6); // Sunday
  });

  it("covers whole weeks ending with the current one, marks the future, fills from rows", () => {
    const rows = new Map([
      ["2026-12-05", { xp: 30, exercises: 4, goalMet: true }],
      ["2026-11-02", { xp: 5, exercises: 1, goalMet: false }],
    ]);
    const cal = buildCalendar("2026-12-05", rows);
    expect(cal).toHaveLength(CALENDAR_WEEKS);
    expect(cal.every((w) => w.length === 7)).toBe(true);
    expect(cal[0]![0]!.day).toBe("2026-10-26");
    expect(cal.at(-1)!.at(-1)!.day).toBe("2026-12-06");
    expect(cal.at(-1)!.at(-1)!.future).toBe(true);
    const today = cal.flat().find((d) => d.day === "2026-12-05")!;
    expect(today).toMatchObject({ xp: 30, exercises: 4, goalMet: true, future: false });
    expect(cal.flat().find((d) => d.day === "2026-11-02")!.xp).toBe(5);
    expect(cal.flat().filter((d) => d.xp > 0)).toHaveLength(2);
  });

  it("crosses month and year boundaries", () => {
    const cal = buildCalendar("2027-01-01", new Map(), 2);
    expect(cal.flat().map((d) => d.day)).toContain("2026-12-31");
    expect(cal[0]![0]!.day).toBe("2026-12-21");
  });
});
