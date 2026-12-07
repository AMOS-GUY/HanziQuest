"use client";

/**
 * Shared candidate sets on the device (D-113). Every write that adds or removes a download
 * changes the sets in the same transaction, so a package never names a set that isn't stored,
 * and a set nothing names is never kept. Rules live in `../candidate-sets.ts`.
 */
import type { PracticePayload } from "@/features/exercises/dto";
import {
  candidateSetId,
  joinPayload,
  referencedSets,
  splitPayload,
  unusedSets,
  type CandidateSetBody,
  type StoredPayload,
} from "../candidate-sets";
import { getDb } from "./db";

type Db = NonNullable<ReturnType<typeof getDb>>;

export const setKey = (userId: string, id: string) => `${userId}:${id}`;

/** The download named a set the device no longer holds (removed by another tab meanwhile). */
export class MissingCandidateSetError extends Error {
  constructor() {
    super("The shared handwriting data for this download is missing.");
  }
}

/** Ids of the sets this account holds, sent with a download so they aren't sent again. */
export async function heldSets(userId: string): Promise<string[]> {
  const db = getDb();
  if (!db) return [];
  const rows = await db.candidateSets.where("userId").equals(userId).toArray();
  return rows.map((r) => r.id);
}

/**
 * Turns a downloaded payload (and the set sent beside it, if any) into what a package stores.
 * Accepts inline candidates too (an older server). Refuses a set whose content doesn't match
 * its id, or a set sent for another id than the payload names.
 */
export function prepareDownload(
  payload: StoredPayload,
  sent: CandidateSetBody | undefined,
): { stored: StoredPayload; set: CandidateSetBody | null } {
  const { stored, set: inline } = splitPayload(payload);
  const set = inline ?? sent ?? null;
  if (set && (set.id !== stored.candidateSet || candidateSetId(set.characters) !== set.id))
    throw new Error("The downloaded handwriting data is damaged. Try again.");
  return { stored, set };
}

/**
 * Inside a transaction over `candidateSets`: stores the set the new download brought, or checks
 * the one it names is still here. Throws `MissingCandidateSetError` (aborting the transaction)
 * when it isn't.
 */
export async function keepSet(
  db: Db,
  userId: string,
  stored: StoredPayload,
  set: CandidateSetBody | null,
  now: string,
) {
  if (!stored.candidateSet) return;
  const key = setKey(userId, stored.candidateSet);
  if (await db.candidateSets.get(key)) return;
  if (!set) throw new MissingCandidateSetError();
  await db.candidateSets.put({
    key,
    userId,
    id: set.id,
    characters: set.characters,
    storedAt: now,
  });
}

/**
 * Inside a transaction over `packages`, `reviewPacks` and `candidateSets`: removes the account's
 * sets that no download names any more.
 */
export async function pruneSets(db: Db, userId: string) {
  const [packages, review, sets] = await Promise.all([
    db.packages.where("userId").equals(userId).toArray(),
    db.reviewPacks.get(userId),
    db.candidateSets.where("userId").equals(userId).toArray(),
  ]);
  const referenced = referencedSets([...packages.map((p) => p.payload), review?.payload]);
  const unused = unusedSets(
    sets.map((s) => s.id),
    referenced,
  );
  if (unused.length) await db.candidateSets.bulkDelete(unused.map((id) => setKey(userId, id)));
}

/** The payload a stored download practises with (`missing`: its set isn't on this device). */
export async function loadPayload(
  userId: string,
  stored: StoredPayload,
): Promise<{ payload: PracticePayload; missing: boolean }> {
  const db = getDb();
  const id = stored.candidateSet;
  const row = id && !stored.candidates ? await db?.candidateSets.get(setKey(userId, id)) : null;
  return joinPayload(stored, new Map(row ? [[row.id, row.characters]] : []));
}

let compacting: Promise<{ packages: number; reviews: number }> | null = null;

/**
 * Moves inline candidates of downloads stored before D-113 into shared sets. One download per
 * transaction, re-read inside it: a download replaced or removed meanwhile is left alone, and a
 * reload or a second tab part-way through simply continues. Safe to run any number of times.
 */
export function compactDownloads(userId: string) {
  compacting ??= compactOnce(userId).finally(() => {
    compacting = null;
  });
  return compacting;
}

async function compactOnce(userId: string) {
  const db = getDb();
  const done = { packages: 0, reviews: 0 };
  if (!db) return done;
  const now = new Date().toISOString();
  const packages = await db.packages
    .where("userId")
    .equals(userId)
    .filter((p) => Array.isArray(p.payload.candidates))
    .toArray();
  for (const pkg of packages) {
    const { stored, set } = splitPayload(pkg.payload);
    const changed = await db.transaction("rw", db.packages, db.candidateSets, async () => {
      const current = await db.packages.get(pkg.lessonId);
      if (
        !current ||
        current.userId !== userId ||
        current.downloadedAt !== pkg.downloadedAt ||
        !current.payload.candidates
      )
        return false;
      await keepSet(db, userId, stored, set, now);
      await db.packages.put({ ...current, payload: stored });
      return true;
    });
    if (changed) done.packages += 1;
  }
  const review = await db.reviewPacks.get(userId);
  if (review && Array.isArray(review.payload.candidates)) {
    const { stored, set } = splitPayload(review.payload);
    const changed = await db.transaction("rw", db.reviewPacks, db.candidateSets, async () => {
      const current = await db.reviewPacks.get(userId);
      if (
        !current ||
        current.sessionId !== review.sessionId ||
        current.downloadedAt !== review.downloadedAt ||
        !current.payload.candidates
      )
        return false;
      await keepSet(db, userId, stored, set, now);
      await db.reviewPacks.put({ ...current, payload: stored });
      return true;
    });
    if (changed) done.reviews += 1;
  }
  return done;
}
