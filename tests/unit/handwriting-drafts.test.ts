/**
 * Unfinished handwriting (D-110): which saved drafts may be restored, how they are cleaned, how
 * stroke times continue, and when an interrupted send is queued.
 */
import { describe, expect, it } from "vitest";
import {
  cleanDrawings,
  continueTime,
  DRAFT_LIMITS,
  DRAFT_MAX_AGE_MS,
  draftKey,
  hasInk,
  isAbandonedSend,
  restorableDraft,
  SENDING_STALE_MS,
} from "@/features/offline/drafts";

const NOW = Date.parse("2026-12-07T12:00:00Z");
const stroke = (...pts: [number, number, number][]) => ({
  points: pts.map(([x, y, t]) => ({ x, y, t })),
});
const exercise = { id: "ex1", characters: ["你", "好"] };
const saved = {
  exerciseId: "ex1",
  characters: ["你", "好"],
  drawings: [[stroke([0.1, 0.1, 0], [0.5, 0.5, 120])], []],
  active: 1,
  hintLevel: 1,
  elapsedMs: 9_000,
  contentVersion: 3,
  updatedAt: new Date(NOW - 60_000).toISOString(),
};

describe("restorableDraft", () => {
  it("restores the same exercise with its strokes, character, hint level and time", () => {
    const d = restorableDraft(saved, exercise, { contentVersion: 3, now: NOW });
    expect(d).toEqual({
      exerciseId: "ex1",
      characters: ["你", "好"],
      drawings: saved.drawings,
      active: 1,
      hintLevel: 1,
      elapsedMs: 9_000,
    });
  });

  it("refuses another exercise, changed characters or another content version", () => {
    expect(
      restorableDraft(saved, { ...exercise, id: "ex2" }, { contentVersion: 3, now: NOW }),
    ).toBeNull();
    expect(
      restorableDraft(
        saved,
        { id: "ex1", characters: ["你", "们"] },
        { contentVersion: 3, now: NOW },
      ),
    ).toBeNull();
    expect(restorableDraft(saved, exercise, { contentVersion: 4, now: NOW })).toBeNull();
    expect(restorableDraft(saved, undefined, { contentVersion: 3, now: NOW })).toBeNull();
  });

  it("drops drafts that are too old or have no ink", () => {
    expect(
      restorableDraft(saved, exercise, { contentVersion: 3, now: NOW + DRAFT_MAX_AGE_MS }),
    ).toBeNull();
    expect(
      restorableDraft({ ...saved, drawings: [[], []] }, exercise, { contentVersion: 3, now: NOW }),
    ).toBeNull();
  });

  it("drops malformed drawings instead of repairing them, and bounds the other fields", () => {
    const bad = { ...saved, drawings: [[{ points: [{ x: "a", y: 0, t: 0 }] }], []] };
    expect(restorableDraft(bad, exercise, { contentVersion: 3, now: NOW })).toBeNull();
    const odd = restorableDraft({ ...saved, active: 7, hintLevel: 9, elapsedMs: 9e12 }, exercise, {
      contentVersion: 3,
      now: NOW,
    });
    expect(odd).toMatchObject({ active: 0, hintLevel: 2, elapsedMs: DRAFT_LIMITS.elapsedMs });
  });

  it("works without a content version (review rounds)", () => {
    const { contentVersion: _cv, ...noVersion } = saved;
    void _cv;
    expect(restorableDraft(noVersion, exercise, { now: NOW })).not.toBeNull();
    expect(restorableDraft(noVersion, exercise, { contentVersion: 3, now: NOW })).toBeNull();
  });
});

describe("cleanDrawings", () => {
  it("needs one stroke list per character and clamps points to the canvas margin", () => {
    expect(cleanDrawings([[]], 2)).toBeNull();
    const out = cleanDrawings([[stroke([-5, 2, -3])]], 1)!;
    expect(out[0]![0]!.points[0]).toEqual({ x: -0.2, y: 1.2, t: 0 });
  });

  it("refuses more strokes or points than the limits", () => {
    const many = Array.from({ length: DRAFT_LIMITS.strokesPerCharacter + 1 }, () =>
      stroke([0, 0, 0]),
    );
    expect(cleanDrawings([many], 1)).toBeNull();
    const long = {
      points: Array.from({ length: DRAFT_LIMITS.pointsPerStroke + 1 }, (_, i) => ({
        x: 0,
        y: 0,
        t: i,
      })),
    };
    expect(cleanDrawings([[long]], 1)).toBeNull();
    expect(cleanDrawings([[{ points: [] }]], 1)).toBeNull();
    expect(cleanDrawings([[stroke([0, Number.NaN, 0])]], 1)).toBeNull();
  });
});

describe("continueTime and helpers", () => {
  it("continues after the last saved point so times keep increasing", () => {
    expect(continueTime([])).toBe(0);
    expect(continueTime([stroke([0, 0, 0], [0, 0, 300]), stroke([0, 0, 900])])).toBe(1_400);
  });

  it("keys drafts per account and context, and knows when ink exists", () => {
    expect(draftKey("u1", "lesson:l1")).toBe("u1:lesson:l1");
    expect(draftKey("u1", "lesson:l1")).not.toBe(draftKey("u2", "lesson:l1"));
    expect(hasInk([[], []])).toBe(false);
    expect(hasInk([[], [stroke([0, 0, 0])]])).toBe(true);
  });

  it("queues an interrupted send only once it is stale", () => {
    const at = new Date(NOW).toISOString();
    expect(isAbandonedSend(at, NOW + 1_000)).toBe(false);
    expect(isAbandonedSend(at, NOW + SENDING_STALE_MS)).toBe(true);
    expect(isAbandonedSend("not a date", NOW)).toBe(true);
  });
});
