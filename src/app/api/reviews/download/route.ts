import { NextResponse } from "next/server";
import { prisma } from "@/lib/database/prisma";
import { apiError, handleApi } from "@/lib/api/respond";
import { rateLimitWrite, requireApiUser } from "@/lib/api/learner";
import { startReviewSession } from "@/features/learning/sessions";
import { getReviewPractice } from "@/features/learning/lesson-data";

/**
 * POST /api/reviews/download: one review round to practise offline (D-104).
 *
 * Starts the review session now, online, so the server records its start. Offline attempts name
 * that session and D-085 accepts their device time only from that start (minus clock skew).
 * The round is the one the review page would start now: the same due characters, in the same
 * priority order. Nothing is scored here; attempts are graded when they sync.
 */
// No body. handleApi still receives the request from Next and checks its origin.
export const POST = handleApi(async () => {
  const user = await requireApiUser();
  const limited = await rateLimitWrite(user.id);
  if (limited) return limited;

  const { session, due } = await startReviewSession(prisma, user.id);
  const payload = await getReviewPractice(due.map((d) => d.exerciseId));
  if (!payload) return apiError(409, "conflict", "Nothing is due for review right now.");
  return NextResponse.json({
    sessionId: session.id,
    startedAt: session.startedAt.toISOString(),
    items: payload.exercises.length,
    payload,
  });
});
