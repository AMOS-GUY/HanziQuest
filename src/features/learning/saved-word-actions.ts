"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/database/prisma";
import { requireUser } from "@/lib/auth/session";
import { learningWriteLimiter } from "@/lib/security/rate-limit";
import { DomainError } from "@/features/administration/services";
import { setWordSaved } from "./saved-words";

const input = z.object({ vocabularyId: z.string().min(1).max(64), saved: z.boolean() });

/** Saves or unsaves a word for the signed-in learner (D-091). */
export async function setWordSavedAction(
  raw: unknown,
): Promise<{ saved?: boolean; error?: string }> {
  const user = await requireUser();
  if (!(await learningWriteLimiter.consume(user.id)).allowed)
    return { error: "Too many changes. Try again in a minute." };
  const parsed = input.safeParse(raw);
  if (!parsed.success) return { error: "Something went wrong. Reload the page and try again." };
  try {
    const result = await setWordSaved(prisma, user.id, parsed.data.vocabularyId, parsed.data.saved);
    revalidatePath("/vocabulary");
    return result;
  } catch (error) {
    if (error instanceof DomainError) return { error: error.message };
    throw error;
  }
}
