"use client";

import Dexie, { type EntityTable } from "dexie";
import type { ReferenceCharacter } from "@/features/handwriting/types";
import type { StoredPayload } from "../candidate-sets";
import type { LibraryEntry } from "../library";
import type { DraftState } from "../drafts";

/**
 * A learning event waiting to be uploaded. Owned by one user; never uploaded for another.
 *
 * Status (D-110): an online attempt is written here as "sending" before its request, so closing
 * the tab mid-request can't lose it. The tab deletes it once the server confirms, or makes it
 * "pending" when the request fails; one left "sending" is queued after `SENDING_STALE_MS`.
 * "pending" waits for upload; "rejected" was refused by the server.
 */
export interface OutboxEvent {
  id: string;
  userId: string;
  type: "attempt" | "lesson.complete";
  payload: Record<string, unknown>;
  createdAt: string;
  status: "sending" | "pending" | "rejected";
  tries: number;
  error?: string;
}

/** A lesson downloaded for offline practice. */
export interface LessonPackage {
  lessonId: string;
  userId: string;
  title: string;
  contentVersion: number;
  downloadedAt: string;
  /** Candidates by shared set id (D-113); packages stored before D-113 hold them inline. */
  payload: StoredPayload;
  /**
   * False for packages downloaded before the offline character library (D-109): their characters
   * aren't in the library until the lesson is downloaded again.
   */
  hasLibrary?: boolean;
}

/**
 * One review round downloaded for offline practice (D-104), at most one per account. The session
 * was started online when it was downloaded; offline attempts name it, so the server accepts
 * their device time only from that start (D-085).
 */
export interface ReviewPack {
  userId: string;
  sessionId: string;
  /** When the server started the session (ISO). */
  startedAt: string;
  downloadedAt: string;
  /** Candidates by shared set id (D-113); rounds stored before D-113 hold them inline. */
  payload: StoredPayload;
}

/**
 * A handwriting candidate set shared by the downloads that name it (D-113), once per account
 * and set (`${userId}:${id}`). Removed in the same transaction as the last download naming it.
 */
export interface CandidateSetRow {
  key: string;
  userId: string;
  id: string;
  characters: ReferenceCharacter[];
  storedAt: string;
}

/**
 * A downloaded lesson or review round in progress on this device (D-108): what was answered and
 * which attempts were queued, so a reload continues instead of starting over. Not learner work
 * by itself (the attempts are in the outbox), so it is deleted with the download.
 */
export interface OfflineRun {
  /** `${userId}:${kind}:${refId}` */
  key: string;
  userId: string;
  /** "lesson-online": a lesson practised online, continued in its session (D-110). */
  kind: "lesson" | "review" | "lesson-online";
  /** Lesson id or review session id. */
  refId: string;
  /** Lesson content version the results belong to (lessons only). */
  contentVersion?: number;
  results: Record<string, string>;
  attemptIds: string[];
  /** The server session the results belong to (online lesson runs, D-110). */
  sessionId?: string;
  updatedAt: string;
}

/**
 * The unfinished drawing of the exercise in progress (D-110), one per account and practice
 * context (`${userId}:${context}`). Never an answer: nothing is graded or synced from it.
 */
export interface DraftRow extends DraftState {
  key: string;
  userId: string;
  context: string;
}

export interface MetaRow {
  key: string;
  value: string;
}

class HanziQuestDb extends Dexie {
  outbox!: EntityTable<OutboxEvent, "id">;
  packages!: EntityTable<LessonPackage, "lessonId">;
  meta!: EntityTable<MetaRow, "key">;
  reviewPacks!: EntityTable<ReviewPack, "userId">;
  runs!: EntityTable<OfflineRun, "key">;
  library!: EntityTable<LibraryEntry, "key">;
  drafts!: EntityTable<DraftRow, "key">;
  candidateSets!: EntityTable<CandidateSetRow, "key">;

  constructor() {
    super("hanziquest");
    this.version(1).stores({
      outbox: "id, userId, createdAt, status",
      packages: "lessonId, userId",
      meta: "key",
    });
    // D-104: adds review packs; the other tables and their data are kept as they are.
    this.version(2).stores({ reviewPacks: "userId" });
    // D-108: remembers runs in progress; nothing else changes.
    this.version(3).stores({ runs: "key, userId" });
    // D-109: the offline character library, one entry per account and character.
    this.version(4).stores({ library: "key, userId" });
    // D-110: unfinished handwriting, one draft per account and practice context.
    this.version(5).stores({ drafts: "key, userId" });
    // D-113: candidate sets shared by downloads. Existing packages keep their inline candidates
    // until `compactDownloads` moves them here, one package per transaction (no upgrade step:
    // hashing them needs no Dexie data, and a long upgrade would block opening the database).
    this.version(6).stores({ candidateSets: "key, userId" });
  }
}

let instance: HanziQuestDb | null = null;

/** The local database, or null where IndexedDB is unavailable (SSR, some private modes). */
export function getDb(): HanziQuestDb | null {
  if (typeof indexedDB === "undefined") return null;
  instance ??= new HanziQuestDb();
  return instance;
}

export async function getMeta(key: string) {
  return (await getDb()?.meta.get(key))?.value ?? null;
}

export async function setMeta(key: string, value: string) {
  await getDb()?.meta.put({ key, value });
}

/** Stable random id for this browser profile. Contains no personal data. */
export async function getDeviceId(): Promise<string> {
  const existing = await getMeta("deviceId");
  if (existing) return existing;
  const id = crypto.randomUUID();
  await setMeta("deviceId", id);
  return id;
}
