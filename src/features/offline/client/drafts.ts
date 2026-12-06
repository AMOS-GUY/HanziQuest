"use client";

import { getDb } from "./db";
import { draftKey, restorableDraft, type DraftState } from "../drafts";

export type Restored = NonNullable<ReturnType<typeof restorableDraft>>;

/**
 * The saved unfinished drawing for `exercise` in this practice context (D-110), or null. A draft
 * that no longer fits (another exercise, changed content, too old, malformed) is deleted.
 */
export async function loadDraft(
  userId: string,
  context: string,
  exercise: { id: string; characters: readonly string[] } | undefined,
  contentVersion?: number,
): Promise<Restored | null> {
  const db = getDb();
  if (!db) return null;
  const key = draftKey(userId, context);
  const row = await db.drafts.get(key);
  if (!row || row.userId !== userId) return null;
  const draft = restorableDraft(row, exercise, { contentVersion, now: Date.now() });
  if (!draft) await db.drafts.delete(key);
  return draft;
}

/** Saves the drawing in progress. False when this browser can't store it. */
export async function saveDraft(
  userId: string,
  context: string,
  state: Omit<DraftState, "updatedAt">,
): Promise<boolean> {
  const db = getDb();
  if (!db) return false;
  try {
    await db.drafts.put({
      ...state,
      key: draftKey(userId, context),
      userId,
      context,
      updatedAt: new Date().toISOString(),
    });
    return true;
  } catch {
    return false;
  }
}

export async function clearDraft(userId: string, context: string) {
  await getDb()?.drafts.delete(draftKey(userId, context));
}
