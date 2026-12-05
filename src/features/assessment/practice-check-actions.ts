"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/database/prisma";
import { requireUser } from "@/lib/auth/session";
import { learningWriteLimiter } from "@/lib/security/rate-limit";
import { DomainError } from "@/features/administration/services";
import { startPracticeCheck, submitPracticeCheck, submissionSchema } from "./practice-check";

const startInput = z.object({ timed: z.boolean() });

/** Starts (or resumes) a practice check and opens it (V3 D). */
export async function startCheckAction(raw: unknown): Promise<{ error?: string }> {
  const user = await requireUser();
  if (!(await learningWriteLimiter.consume(user.id)).allowed)
    return { error: "Too many requests. Try again in a minute." };
  const parsed = startInput.safeParse(raw);
  if (!parsed.success) return { error: "Something went wrong. Reload the page and try again." };
  let id: string;
  try {
    id = (await startPracticeCheck(prisma, user.id, { timed: parsed.data.timed })).id;
  } catch (error) {
    if (error instanceof DomainError) return { error: error.message };
    throw error;
  }
  redirect(`/checks/${id}`);
}

/** Scores the learner's answers on the server. */
export async function submitCheckAction(raw: unknown): Promise<{ error?: string }> {
  const user = await requireUser();
  if (!(await learningWriteLimiter.consume(user.id)).allowed)
    return { error: "Too many requests. Try again in a minute." };
  const parsed = submissionSchema.safeParse(raw);
  if (!parsed.success) return { error: "Something went wrong. Reload the page and try again." };
  try {
    await submitPracticeCheck(prisma, user.id, parsed.data);
    return {};
  } catch (error) {
    if (error instanceof DomainError) return { error: error.message };
    throw error;
  }
}
