import { NextResponse } from "next/server";
import { prisma } from "@/lib/database/prisma";
import { z } from "zod";
import { apiError, handleApi, readJson } from "@/lib/api/respond";
import { heldSetIds, MAX_HELD_SETS, shareCandidates } from "@/features/offline/candidate-sets";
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
// Optional body: the candidate sets the device holds (D-113). No body: an older client, which
// gets the candidates inline. handleApi checks the request's origin.
export const POST = handleApi(async (request: Request) => {
  const user = await requireApiUser();
  const limited = await rateLimitWrite(user.id);
  if (limited) return limited;

  const held = await heldFromBody(request);
  const { session, due } = await startReviewSession(prisma, user.id);
  const payload = await getReviewPractice(due.map((d) => d.exerciseId));
  if (!payload) return apiError(409, "conflict", "Nothing is due for review right now.");
  const shared = shareCandidates(payload, held);
  return NextResponse.json({
    sessionId: session.id,
    startedAt: session.startedAt.toISOString(),
    items: payload.exercises.length,
    payload: shared.payload,
    candidateSet: shared.candidateSet,
  });
});

const bodySchema = z.object({
  candidateSets: z.array(z.string().max(64)).max(MAX_HELD_SETS).optional(),
});

async function heldFromBody(request: Request) {
  if (!request.headers.get("content-type")?.includes("application/json")) return undefined;
  const body = bodySchema.parse(await readJson(request, 4_000));
  return heldSetIds(body.candidateSets);
}
