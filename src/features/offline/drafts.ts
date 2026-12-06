/**
 * Unfinished handwriting (D-110). Pure rules, no browser APIs, so they are unit-tested directly.
 *
 * A draft is the drawing of the exercise in progress: its strokes per character, the character
 * being written, the hint level and the time spent so far. It is saved on the device after every
 * finished stroke and restored when the learner comes back to the same exercise. A draft is
 * never an answer: nothing is graded, queued, synced or rewarded from it. When the learner
 * checks the exercise, the attempt goes to the outbox and the draft is deleted.
 */
import type { InkPoint, InkStroke } from "@/features/handwriting/types";

/** Bounds that keep a damaged or hostile draft from filling memory or the canvas. */
export const DRAFT_LIMITS = {
  strokesPerCharacter: 80,
  pointsPerStroke: 2_000,
  characters: 8,
  /** An hour, like the attempt's `durationMs` cap. */
  elapsedMs: 3_600_000,
} as const;

/** Drafts older than this are dropped rather than restored. */
export const DRAFT_MAX_AGE_MS = 30 * 24 * 3_600_000;

export interface DraftState {
  exerciseId: string;
  /** The exercise's characters when the draft was saved (the exercise must still match). */
  characters: string[];
  drawings: InkStroke[][];
  active: number;
  hintLevel: number;
  elapsedMs: number;
  /** Lesson content version, when the context has one. */
  contentVersion?: number;
  updatedAt: string;
}

export function draftKey(userId: string, context: string) {
  return `${userId}:${context}`;
}

/** True when something was drawn (an empty canvas isn't worth saving). */
export function hasInk(drawings: readonly InkStroke[][]): boolean {
  return drawings.some((d) => d.length > 0);
}

function cleanPoint(p: unknown): InkPoint | null {
  if (!p || typeof p !== "object") return null;
  const { x, y, t } = p as Record<string, unknown>;
  if (typeof x !== "number" || typeof y !== "number" || typeof t !== "number") return null;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(t)) return null;
  return {
    x: Math.min(1.2, Math.max(-0.2, x)),
    y: Math.min(1.2, Math.max(-0.2, y)),
    t: Math.max(0, Math.round(t)),
  };
}

/** Valid strokes only, within the limits; anything malformed is dropped, never repaired. */
export function cleanDrawings(value: unknown, characters: number): InkStroke[][] | null {
  if (!Array.isArray(value) || value.length !== characters) return null;
  const out: InkStroke[][] = [];
  for (const strokes of value) {
    if (!Array.isArray(strokes) || strokes.length > DRAFT_LIMITS.strokesPerCharacter) return null;
    const clean: InkStroke[] = [];
    for (const stroke of strokes) {
      const points = (stroke as { points?: unknown })?.points;
      if (!Array.isArray(points) || points.length === 0) return null;
      if (points.length > DRAFT_LIMITS.pointsPerStroke) return null;
      const cleaned = points.map(cleanPoint);
      if (cleaned.some((p) => p === null)) return null;
      clean.push({ points: cleaned as InkPoint[] });
    }
    out.push(clean);
  }
  return out;
}

/**
 * The draft to restore for `exercise`, or null. A draft is restored only for the same exercise
 * with the same characters and content version, and when it isn't too old. Anything else is
 * stale and the caller deletes it.
 */
export function restorableDraft(
  draft: unknown,
  exercise: { id: string; characters: readonly string[] } | undefined,
  options: { contentVersion?: number; now: number },
): Omit<DraftState, "updatedAt" | "contentVersion"> | null {
  if (!draft || typeof draft !== "object" || !exercise) return null;
  const d = draft as Partial<DraftState>;
  if (d.exerciseId !== exercise.id) return null;
  if (
    !Array.isArray(d.characters) ||
    d.characters.join("\u0000") !== exercise.characters.join("\u0000")
  )
    return null;
  if (exercise.characters.length > DRAFT_LIMITS.characters) return null;
  if (d.contentVersion !== options.contentVersion) return null;
  const updated = typeof d.updatedAt === "string" ? Date.parse(d.updatedAt) : NaN;
  if (!Number.isFinite(updated) || options.now - updated > DRAFT_MAX_AGE_MS) return null;
  const drawings = cleanDrawings(d.drawings, exercise.characters.length);
  if (!drawings || !hasInk(drawings)) return null;
  const active =
    Number.isInteger(d.active) && d.active! >= 0 && d.active! < drawings.length ? d.active! : 0;
  const hintLevel =
    Number.isInteger(d.hintLevel) && d.hintLevel! >= 0 ? Math.min(d.hintLevel!, 2) : 0;
  const elapsedMs =
    typeof d.elapsedMs === "number" && Number.isFinite(d.elapsedMs)
      ? Math.min(DRAFT_LIMITS.elapsedMs, Math.max(0, Math.round(d.elapsedMs)))
      : 0;
  return {
    exerciseId: exercise.id,
    characters: [...exercise.characters],
    drawings,
    active,
    hintLevel,
    elapsedMs,
  };
}

/**
 * Where the time of the next point starts when drawing continues on restored strokes: just after
 * the last saved point, so stroke times keep increasing across a reload.
 */
export function continueTime(strokes: readonly InkStroke[], gapMs = 500): number {
  let last = -1;
  for (const s of strokes) for (const p of s.points) if (p.t > last) last = p.t;
  return last < 0 ? 0 : last + gapMs;
}

/** An attempt written to the outbox before it is sent is "sending" until the server answers. */
export const SENDING_STALE_MS = 45_000;

/**
 * True when an attempt left in "sending" was abandoned (the tab closed or crashed mid-request),
 * so it should be queued for upload. A live tab's request settles well within the limit; a second
 * upload of the same attempt is harmless anyway (the server is idempotent on `clientEventId`).
 */
export function isAbandonedSend(createdAt: string, now: number): boolean {
  const t = Date.parse(createdAt);
  return !Number.isFinite(t) || now - t >= SENDING_STALE_MS;
}
