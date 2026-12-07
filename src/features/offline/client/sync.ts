"use client";

import {
  getDb,
  getDeviceId,
  getMeta,
  setMeta,
  type LessonPackage,
  type OutboxEvent,
  type ReviewPack,
} from "./db";
import type { CandidateSetBody, StoredPayload } from "../candidate-sets";
import {
  heldSets,
  keepSet,
  MissingCandidateSetError,
  prepareDownload,
  pruneSets,
} from "./candidate-sets";
import { flushStopReason, type FlushStop } from "../resume";
import { applyLessonDownload, applyLessonRemoval, type OfflineCharacter } from "../library";
import { isAbandonedSend } from "../drafts";

const BATCH = 25;

export async function enqueue(
  userId: string,
  event: Pick<OutboxEvent, "id" | "type" | "payload">,
): Promise<boolean> {
  const db = getDb();
  if (!db) return false;
  await db.outbox.put({
    ...event,
    userId,
    createdAt: new Date().toISOString(),
    status: "pending",
    tries: 0,
  });
  return true;
}

/**
 * Write-ahead for an online attempt (D-110): stores it as "sending" before the request, so a
 * tab closed mid-request still uploads it later. False when the device can't store it.
 */
export async function writeAhead(
  userId: string,
  event: Pick<OutboxEvent, "id" | "type" | "payload">,
): Promise<boolean> {
  const db = getDb();
  if (!db) return false;
  try {
    await db.outbox.put({
      ...event,
      userId,
      createdAt: new Date().toISOString(),
      status: "sending",
      tries: 0,
    });
    return true;
  } catch {
    // Storage full or blocked: the attempt is still sent, just not protected.
    return false;
  }
}

/** The server confirmed (or refused) the attempt: the write-ahead copy is no longer needed. */
export async function settleSent(id: string) {
  await getDb()
    ?.outbox.where("id")
    .equals(id)
    .filter((e) => e.status === "sending")
    .delete();
}

/** The request failed in a way worth retrying: the attempt waits for upload. */
export async function queueSent(id: string) {
  const db = getDb();
  if (!db) return false;
  const row = await db.outbox.get(id);
  if (!row) return false;
  if (row.status === "sending") await db.outbox.update(id, { status: "pending" });
  return true;
}

/**
 * Queues attempts left "sending" by a tab that closed or crashed mid-request. With `all`, every
 * one is queued (sign-out: this tab is the one leaving). Returns how many were queued.
 */
export async function recoverAbandoned(userId: string, { all = false } = {}) {
  const db = getDb();
  if (!db) return 0;
  const now = Date.now();
  const stuck = await db.outbox
    .where("userId")
    .equals(userId)
    .filter((e) => e.status === "sending" && (all || isAbandonedSend(e.createdAt, now)))
    .toArray();
  if (stuck.length === 0) return 0;
  await db.outbox.bulkUpdate(stuck.map((e) => ({ key: e.id, changes: { status: "pending" } })));
  return stuck.length;
}

export interface FlushResult {
  sent: number;
  rejected: number;
  /** True when the upload stopped because the network or session is unavailable. */
  interrupted: boolean;
  /** Why it stopped (D-108): no answer, signed out or expired, or a server problem. */
  reason?: FlushStop;
}

const lastSyncedKey = (userId: string) => `lastSynced:${userId}`;

/** When the server last confirmed an upload from this device for this account (ISO). */
export function lastSyncedAt(userId: string) {
  return getMeta(lastSyncedKey(userId));
}

/** Why the last upload attempt for this account stopped, until one succeeds. */
const stopKey = (userId: string) => `syncStop:${userId}`;
export function lastSyncStop(userId: string) {
  return getMeta(stopKey(userId)) as Promise<FlushStop | null>;
}

let running: Promise<FlushResult> | null = null;

/** Uploads this user's pending events in the order they were recorded. Safe to call often. */
export function flushOutbox(userId: string): Promise<FlushResult> {
  running ??= doFlush(userId).finally(() => {
    running = null;
  });
  return running;
}

function doFlush(userId: string): Promise<FlushResult> {
  return flushOnce(userId).then(async (r) => {
    const db = getDb();
    if (db) {
      if (r.interrupted && r.reason) await setMeta(stopKey(userId), r.reason);
      else await db.meta.delete(stopKey(userId));
      if (r.sent > 0) await setMeta(lastSyncedKey(userId), new Date().toISOString());
    }
    return r;
  });
}

async function flushOnce(userId: string): Promise<FlushResult> {
  const db = getDb();
  const result: FlushResult = { sent: 0, rejected: 0, interrupted: false };
  if (!db) return result;
  await recoverAbandoned(userId);
  const deviceId = await getDeviceId();
  // Shrinks when the server says a batch is too large (413); a single oversized event is
  // marked rejected so it can't block the queue.
  let batchSize = BATCH;
  for (;;) {
    const events = await db.outbox
      .where("userId")
      .equals(userId)
      .filter((e) => e.status === "pending")
      .sortBy("createdAt");
    if (events.length === 0) return result;
    const batch = events.slice(0, batchSize);
    let response: Response;
    try {
      response = await fetch("/api/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          deviceId,
          events: batch.map((e) => ({
            id: e.id,
            type: e.type,
            clientCreatedAt: e.createdAt,
            payload: e.payload,
          })),
        }),
      });
    } catch {
      return { ...result, interrupted: true, reason: flushStopReason(null) };
    }
    if (response.status === 413) {
      if (batchSize > 1) {
        batchSize = Math.max(1, Math.floor(batchSize / 4));
        continue;
      }
      await db.outbox.update(batch[0]!.id, { status: "rejected", error: "Too large to sync" });
      result.rejected += 1;
      continue;
    }
    if (!response.ok) {
      // 401: signed out; 429/5xx: try later. Nothing is dropped.
      await db.outbox.bulkUpdate(
        batch.map((e) => ({ key: e.id, changes: { tries: e.tries + 1 } })),
      );
      return { ...result, interrupted: true, reason: flushStopReason(response.status) };
    }
    const body = (await response.json()) as {
      results: { id: string; status: "processed" | "duplicate" | "rejected"; error?: string }[];
    };
    for (const r of body.results) {
      if (r.status === "rejected") {
        result.rejected += 1;
        await db.outbox.update(r.id, { status: "rejected", error: r.error ?? "Rejected" });
      } else {
        result.sent += 1;
        await db.outbox.delete(r.id);
      }
    }
    if (body.results.length === 0) return result;
  }
}

interface LessonDownloadBody {
  lessonId: string;
  title: string;
  contentVersion: number;
  payload: StoredPayload;
  /** The shared candidate set, sent when this device doesn't hold it (D-113). */
  candidateSet?: CandidateSetBody;
  /** The offline character library's part (D-109). */
  characters?: OfflineCharacter[];
}

/**
 * Downloads a lesson package for offline practice. The request names the candidate sets this
 * account already holds, so the level's set is sent once, not with every lesson (D-113).
 */
export async function downloadLesson(userId: string, lessonId: string): Promise<LessonPackage> {
  const db = getDb();
  if (!db) throw new Error("Offline storage isn't available in this browser.");
  const deviceId = await getDeviceId();
  const fetchLesson = async (candidateSets: string[]) => {
    const response = await fetch(`/api/lessons/${encodeURIComponent(lessonId)}/download`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ deviceId, candidateSets }),
    });
    if (!response.ok) throw new Error("Couldn't download this lesson. Try again.");
    return (await response.json()) as LessonDownloadBody;
  };
  const body = await fetchLesson(await heldSets(userId));
  try {
    return await storeLesson(userId, lessonId, body);
  } catch (e) {
    // Another tab removed the set this download relied on: ask again, sending nothing as held.
    if (!(e instanceof MissingCandidateSetError)) throw e;
    return storeLesson(userId, lessonId, await fetchLesson([]));
  }
}

async function storeLesson(userId: string, lessonId: string, body: LessonDownloadBody) {
  const db = getDb()!;
  const { characters, candidateSet, payload, ...rest } = body;
  const { stored, set } = prepareDownload(payload, candidateSet);
  const now = new Date().toISOString();
  const pkg: LessonPackage = {
    ...rest,
    payload: stored,
    userId,
    downloadedAt: now,
    hasLibrary: Array.isArray(characters),
  };
  await db.transaction(
    "rw",
    [db.packages, db.runs, db.library, db.candidateSets, db.reviewPacks],
    async () => {
      const previous = await db.packages.get(lessonId);
      await keepSet(db, userId, stored, set, now);
      await db.packages.put(pkg);
      // The library keeps one entry per character; this lesson joins (or leaves) each entry.
      if (characters) {
        const existing = await db.library.where("userId").equals(userId).toArray();
        const change = applyLessonDownload(existing, userId, lessonId, characters, now);
        await db.library.bulkPut(change.put);
        await db.library.bulkDelete(change.remove);
      }
      // A run saved for other content can't continue on the new exercises.
      if (previous && previous.contentVersion !== pkg.contentVersion)
        await db.runs
          .where("userId")
          .equals(userId)
          .filter((r) => r.refId === lessonId)
          .delete();
      // An update may name another set: the old one goes once nothing names it.
      await pruneSets(db, userId);
    },
  );
  return pkg;
}

/**
 * Removes a downloaded lesson and its saved place. Queued results are kept and still sync.
 * Library characters and candidate sets another download still needs stay (D-109, D-113).
 */
export async function removeLesson(lessonId: string) {
  const db = getDb();
  if (!db) return;
  await db.transaction(
    "rw",
    [db.packages, db.runs, db.library, db.drafts, db.candidateSets, db.reviewPacks],
    async () => {
      const pkg = await db.packages.get(lessonId);
      await db.packages.delete(lessonId);
      await db.runs.filter((r) => r.kind === "lesson" && r.refId === lessonId).delete();
      // The unfinished drawing of the offline run goes with it (D-110).
      await db.drafts.filter((d) => d.context === `offline-lesson:${lessonId}`).delete();
      if (pkg) {
        const existing = await db.library.where("userId").equals(pkg.userId).toArray();
        const change = applyLessonRemoval(existing, lessonId);
        await db.library.bulkPut(change.put);
        await db.library.bulkDelete(change.remove);
        await pruneSets(db, pkg.userId);
      }
    },
  );
}

/** Removes every downloaded lesson of the account, the same way as removing them one by one. */
export async function removeAllLessons(userId: string) {
  const db = getDb();
  if (!db) return;
  const ids = await db.packages.where("userId").equals(userId).primaryKeys();
  for (const id of ids) await removeLesson(id);
}

/**
 * The server's current version of each downloaded lesson (null: no longer available to this
 * learner). Null overall when the server couldn't be asked.
 */
export async function lessonVersions(
  lessonIds: readonly string[],
): Promise<Record<string, number | null> | null> {
  if (lessonIds.length === 0) return {};
  try {
    const response = await fetch("/api/lessons/versions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ lessonIds }),
    });
    if (!response.ok) return null;
    const body = (await response.json()) as {
      lessons: { lessonId: string; contentVersion: number | null }[];
    };
    return Object.fromEntries(body.lessons.map((l) => [l.lessonId, l.contentVersion]));
  } catch {
    return null;
  }
}

/**
 * Downloads one review round for offline practice (D-104), replacing any earlier one. Stored only
 * once the whole response has arrived, so an interrupted download leaves nothing half-saved. Its
 * candidate set is shared with downloaded lessons that use the same one (D-113).
 */
export async function downloadReviewPack(userId: string): Promise<ReviewPack> {
  const db = getDb();
  if (!db) throw new Error("Offline storage isn't available in this browser.");
  const fetchRound = async (candidateSets: string[]) => {
    const response = await fetch("/api/reviews/download", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ candidateSets }),
    });
    if (response.status === 409) throw new Error("Nothing is due for review right now.");
    if (!response.ok) throw new Error("Couldn't download your review. Try again.");
    return (await response.json()) as {
      sessionId: string;
      startedAt: string;
      payload: StoredPayload;
      candidateSet?: CandidateSetBody;
    };
  };
  const store = async (body: Awaited<ReturnType<typeof fetchRound>>) => {
    const { stored, set } = prepareDownload(body.payload, body.candidateSet);
    const now = new Date().toISOString();
    const pack: ReviewPack = {
      userId,
      sessionId: body.sessionId,
      startedAt: body.startedAt,
      downloadedAt: now,
      payload: stored,
    };
    await db.transaction("rw", [db.reviewPacks, db.packages, db.candidateSets], async () => {
      await keepSet(db, userId, stored, set, now);
      await db.reviewPacks.put(pack);
      await pruneSets(db, userId);
    });
    return pack;
  };
  const body = await fetchRound(await heldSets(userId));
  try {
    return await store(body);
  } catch (e) {
    if (!(e instanceof MissingCandidateSetError)) throw e;
    // A retry starts another review session on the server; the first one just ends unused.
    return store(await fetchRound([]));
  }
}

/** Removes the review round and its saved place. Queued results are kept and still sync. */
export async function removeReviewPack(userId: string) {
  const db = getDb();
  if (!db) return;
  await db.transaction(
    "rw",
    [db.reviewPacks, db.runs, db.drafts, db.packages, db.candidateSets],
    async () => {
      await db.reviewPacks.delete(userId);
      await db.runs
        .where("userId")
        .equals(userId)
        .filter((r) => r.kind === "review")
        .delete();
      await db.drafts
        .where("userId")
        .equals(userId)
        .filter((d) => d.context.startsWith("review:"))
        .delete();
      await pruneSets(db, userId);
    },
  );
}

/** Removes a queued event the server refused (it will never be accepted). */
export async function dismissRejected(id: string) {
  const db = getDb();
  const row = await db?.outbox.get(id);
  if (row?.status === "rejected") await db!.outbox.delete(id);
}
