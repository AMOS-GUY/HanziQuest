"use client";

import Dexie, { type EntityTable } from "dexie";
import type { PracticePayload } from "@/features/exercises/dto";

/** A learning event waiting to be uploaded. Owned by one user; never uploaded for another. */
export interface OutboxEvent {
  id: string;
  userId: string;
  type: "attempt" | "lesson.complete";
  payload: Record<string, unknown>;
  createdAt: string;
  status: "pending" | "rejected";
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
  payload: PracticePayload;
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
  payload: PracticePayload;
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

  constructor() {
    super("hanziquest");
    this.version(1).stores({
      outbox: "id, userId, createdAt, status",
      packages: "lessonId, userId",
      meta: "key",
    });
    // D-104: adds review packs; the other tables and their data are kept as they are.
    this.version(2).stores({ reviewPacks: "userId" });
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
