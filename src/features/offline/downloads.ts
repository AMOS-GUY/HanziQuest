import type { PrismaClient } from "@/generated/prisma/client";
import { LEARNER_VISIBLE_LESSON } from "@/features/curriculum/visibility";
import type { OfflineCharacter } from "./library";

/**
 * Records that a learner's device downloaded a lesson for offline practice. The caller (the
 * download route) has already checked the lesson is visible and not locked.
 *
 * `firstDownloadedAt` is set when the row is created and never updated: re-downloads move only
 * `downloadedAt` and `contentVersion`. Offline attempts may not predate the first download
 * (D-085), so a re-download can never widen that window. The row is per learner and device, so
 * another learner, or another device, never shares it.
 */
export async function recordLessonDownload(
  prisma: PrismaClient,
  input: { userId: string; clientDeviceId: string; lessonId: string; contentVersion: number },
  now: Date = new Date(),
) {
  const { userId, clientDeviceId, lessonId, contentVersion } = input;
  const device = await prisma.device.upsert({
    where: { userId_clientId: { userId, clientId: clientDeviceId } },
    create: { userId, clientId: clientDeviceId },
    update: { lastSeenAt: now },
  });
  return prisma.downloadedContentVersion.upsert({
    where: { deviceId_lessonId: { deviceId: device.id, lessonId } },
    create: {
      userId,
      deviceId: device.id,
      lessonId,
      contentVersion,
      downloadedAt: now,
      firstDownloadedAt: now,
    },
    // Never `firstDownloadedAt` here.
    update: { contentVersion, downloadedAt: now },
  });
}

/** At most this many lessons per version check. */
export const MAX_VERSION_CHECK = 100;

/**
 * The current content version of each requested lesson a learner can see (D-108), so a device
 * can tell an outdated or withdrawn download. A lesson that isn't visible (unpublished, or in an
 * unpublished curriculum) or doesn't exist is reported as null. Reveals nothing else.
 */
export async function lessonVersions(
  prisma: PrismaClient,
  lessonIds: readonly string[],
): Promise<{ lessonId: string; contentVersion: number | null }[]> {
  const ids = [...new Set(lessonIds)].slice(0, MAX_VERSION_CHECK);
  const rows = await prisma.lesson.findMany({
    where: { id: { in: ids }, ...LEARNER_VISIBLE_LESSON },
    select: { id: true, contentVersion: true },
  });
  const byId = new Map(rows.map((r) => [r.id, r.contentVersion]));
  return ids.map((lessonId) => ({ lessonId, contentVersion: byId.get(lessonId) ?? null }));
}

/**
 * The library part of a lesson download (D-109): the lesson's characters from their existing
 * records, each with the lesson's words that use it. The caller has checked the lesson is visible
 * and not locked. Nothing is derived: a missing traditional form stays null.
 */
export async function lessonLibrary(
  prisma: PrismaClient,
  lessonId: string,
): Promise<OfflineCharacter[]> {
  const lesson = await prisma.lesson.findUnique({
    where: { id: lessonId },
    select: {
      characters: {
        orderBy: { position: "asc" },
        select: {
          character: {
            select: {
              hanzi: true,
              traditional: true,
              pinyin: true,
              pinyinAlternatives: true,
              meaning: true,
              strokeCount: true,
              hasStrokeData: true,
              verification: true,
            },
          },
        },
      },
      vocabulary: {
        orderBy: { position: "asc" },
        select: {
          vocabulary: {
            select: {
              simplified: true,
              pinyin: true,
              meaning: true,
              characters: { select: { character: { select: { hanzi: true } } } },
            },
          },
        },
      },
    },
  });
  if (!lesson) return [];
  const words = lesson.vocabulary.map((v) => v.vocabulary);
  return lesson.characters.map(({ character: c }) => ({
    ...c,
    words: words
      .filter((w) => w.characters.some((x) => x.character.hanzi === c.hanzi))
      .map(({ simplified, pinyin, meaning }) => ({ simplified, pinyin, meaning })),
  }));
}
