import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/database/prisma";
import { handleApi, readJson } from "@/lib/api/respond";
import { rateLimitWrite, requireApiUser } from "@/lib/api/learner";
import { resumeOrStartLessonSession, startReviewSession } from "@/features/learning/sessions";

const bodySchema = z.union([
  // `resumeSessionId`: continue the session saved on the device after a reload (D-110).
  z.object({
    lessonId: z.string().min(1).max(64),
    resumeSessionId: z.string().min(1).max(64).optional(),
  }),
  z.object({ type: z.literal("REVIEW") }),
]);

/**
 * POST /api/sessions — start a lesson session ({ lessonId }, optionally continuing
 * `resumeSessionId`) or a review session ({ type: "REVIEW" }).
 */
export const POST = handleApi(async (request: Request) => {
  const user = await requireApiUser();
  const limited = await rateLimitWrite(user.id);
  if (limited) return limited;
  const body = bodySchema.parse(await readJson(request, 4_000));
  const { session, resumed } =
    "lessonId" in body
      ? await resumeOrStartLessonSession(prisma, user.id, body.lessonId, body.resumeSessionId)
      : { session: (await startReviewSession(prisma, user.id)).session, resumed: false };
  return NextResponse.json(
    { sessionId: session.id, startedAt: session.startedAt, resumed },
    { status: resumed ? 200 : 201 },
  );
});
