/**
 * Saved words (sprint batch C, D-091). A learner's own bookmark list. Only words in a lesson
 * the learner can see may be saved; saving and unsaving are idempotent single statements, so
 * double clicks and retries are harmless. Bookmarks never touch progress, XP or schedules.
 */
import type { PrismaClient } from "@/generated/prisma/client";
import { DomainError } from "@/features/administration/services";
import { LEARNER_VISIBLE_LESSON } from "@/features/curriculum/visibility";

/** Upper bound per learner, against scripted abuse; far above any real word list. */
export const MAX_SAVED_WORDS = 2000;

export async function setWordSaved(
  prisma: PrismaClient,
  userId: string,
  vocabularyId: string,
  saved: boolean,
): Promise<{ saved: boolean }> {
  if (!saved) {
    await prisma.savedWord.deleteMany({ where: { userId, vocabularyId } });
    return { saved: false };
  }
  const visible = await prisma.vocabulary.count({
    where: { id: vocabularyId, lessons: { some: { lesson: LEARNER_VISIBLE_LESSON } } },
  });
  if (visible === 0) throw new DomainError("not_found", "Word not found.");
  if (await isWordSaved(prisma, userId, vocabularyId)) return { saved: true };
  const count = await prisma.savedWord.count({ where: { userId } });
  if (count >= MAX_SAVED_WORDS)
    throw new DomainError("conflict", `You can save up to ${MAX_SAVED_WORDS} words.`);
  await prisma.savedWord.createMany({ data: [{ userId, vocabularyId }], skipDuplicates: true });
  return { saved: true };
}

export async function isWordSaved(prisma: PrismaClient, userId: string, vocabularyId: string) {
  return (await prisma.savedWord.count({ where: { userId, vocabularyId } })) > 0;
}
