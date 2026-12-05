import { describe, expect, it } from "vitest";
import {
  CHALLENGE_REWARDS,
  challengeProgress,
  todaysPlan,
  WEEKLY_CHALLENGES,
} from "@/features/learning/plan";

const base = {
  dueNow: 0,
  reviewsToday: 0,
  nextLesson: null,
  lessonsToday: 0,
  needsWork: 0,
  goalMet: false,
};

describe("today's plan (V3 F)", () => {
  it("puts due reviews first, then the next lesson, weak characters and the goal", () => {
    const plan = todaysPlan({
      ...base,
      dueNow: 4,
      nextLesson: { id: "l2", title: "Numbers" },
      needsWork: 2,
    });
    expect(plan.map((s) => s.key)).toEqual(["review", "lesson", "weak", "goal"]);
    expect(plan[0]).toMatchObject({ label: "Review 4 characters", href: "/review", done: false });
    expect(plan[1]).toMatchObject({ href: "/learn/l2", done: false });
  });

  it("ticks what was done today and leaves out what doesn't apply", () => {
    const plan = todaysPlan({
      ...base,
      reviewsToday: 3,
      lessonsToday: 1,
      nextLesson: { id: "l3", title: "Family" },
      goalMet: true,
    });
    expect(plan.map((s) => [s.key, s.done])).toEqual([
      ["review", true],
      ["lesson", true],
      ["goal", true],
    ]);
  });

  it("a brand-new learner gets the first lesson and the goal", () => {
    const plan = todaysPlan({ ...base, nextLesson: { id: "l1", title: "Hello" } });
    expect(plan.map((s) => s.key)).toEqual(["lesson", "goal"]);
  });
});

describe("weekly challenges (V3 E)", () => {
  it("track progress and completion without any reward", () => {
    const progress = challengeProgress({ recallDays: 5, reviewRemembered: 4, lessonsCompleted: 2 });
    expect(progress.map((c) => [c.key, c.value, c.done])).toEqual([
      ["recall-days", 3, true],
      ["review-remembered", 4, false],
      ["lessons", 2, true],
    ]);
  });

  it("have no active reward: the owner hasn't approved new XP sources", () => {
    expect(CHALLENGE_REWARDS).toEqual({ active: false, xp: 0 });
    for (const c of WEEKLY_CHALLENGES) expect(Object.keys(c)).not.toContain("xp");
  });
});
