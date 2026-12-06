"use client";

import { getDb, type OfflineRun } from "./db";
import { keepKnownResults, mergeAttemptIds, resumeIndex } from "../resume";

export function runKey(userId: string, kind: OfflineRun["kind"], refId: string) {
  return `${userId}:${kind}:${refId}`;
}

export interface RunProgress {
  results: Record<string, string>;
  attemptIds: string[];
  /** Online lesson runs: the server session the results belong to (D-110). */
  sessionId?: string;
}

/**
 * The saved progress of a run, or null to start fresh. A lesson run saved for another content
 * version is dropped: its exercises may have changed.
 */
export async function loadRun(
  userId: string,
  kind: OfflineRun["kind"],
  refId: string,
  exerciseIds: readonly string[],
  contentVersion?: number,
): Promise<(RunProgress & { index: number }) | null> {
  const db = getDb();
  if (!db) return null;
  const key = runKey(userId, kind, refId);
  const run = await db.runs.get(key);
  if (!run || run.userId !== userId) return null;
  if (kind !== "review" && run.contentVersion !== contentVersion) {
    await db.runs.delete(key);
    return null;
  }
  const results = keepKnownResults(exerciseIds, run.results);
  const index = resumeIndex(exerciseIds, results);
  if (index === null) return null;
  return { results, attemptIds: run.attemptIds, index, sessionId: run.sessionId };
}

export async function saveRun(
  userId: string,
  kind: OfflineRun["kind"],
  refId: string,
  progress: RunProgress,
  contentVersion?: number,
) {
  const db = getDb();
  if (!db) return;
  const key = runKey(userId, kind, refId);
  const stored = await db.runs.get(key);
  // A new server session starts the run over: earlier attempts belong to the old one.
  const sameSession = !stored?.sessionId || stored.sessionId === progress.sessionId;
  const earlier = sameSession ? (stored?.attemptIds ?? []) : [];
  await db.runs.put({
    key,
    userId,
    kind,
    refId,
    contentVersion,
    results: progress.results,
    attemptIds: mergeAttemptIds(earlier, progress.attemptIds),
    ...(progress.sessionId ? { sessionId: progress.sessionId } : {}),
    updatedAt: new Date().toISOString(),
  });
}

export async function clearRun(userId: string, kind: OfflineRun["kind"], refId: string) {
  await getDb()?.runs.delete(runKey(userId, kind, refId));
}
