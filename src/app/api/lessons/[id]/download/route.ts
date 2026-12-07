import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/database/prisma";
import { apiError, handleApi, readJson } from "@/lib/api/respond";
import { rateLimitWrite, requireApiUser } from "@/lib/api/learner";
import { getLessonPractice } from "@/features/learning/lesson-data";
import { getLessonState } from "@/features/progression/lesson-states";
import { lessonLibrary, recordLessonDownload } from "@/features/offline/downloads";
import { heldSetIds, MAX_HELD_SETS, shareCandidates } from "@/features/offline/candidate-sets";

const bodySchema = z.object({
  deviceId: z.uuid(),
  // Candidate sets the device holds (D-113). Absent: an older client wanting them inline.
  candidateSets: z.array(z.string().max(64)).max(MAX_HELD_SETS).optional(),
});

/**
 * POST /api/lessons/:id/download — returns an offline package for an unlocked lesson and
 * records which content version this device holds.
 */
export const POST = handleApi(
  async (request: Request, context: { params: Promise<{ id: string }> }) => {
    const user = await requireApiUser();
    const limited = await rateLimitWrite(user.id);
    if (limited) return limited;
    const { id } = await context.params;
    const body = bodySchema.parse(await readJson(request, 8_000));
    const { deviceId } = body;

    const state = await getLessonState(prisma, user.id, id);
    if (!state) return apiError(404, "not_found", "Lesson not found.");
    if (state === "LOCKED")
      return apiError(403, "forbidden", "Complete the previous lesson first.");
    const [lesson, payload, characters] = await Promise.all([
      prisma.lesson.findUniqueOrThrow({
        where: { id },
        select: { id: true, title: true, contentVersion: true },
      }),
      getLessonPractice(id),
      // The offline character library's part (D-109): this lesson's characters and words.
      lessonLibrary(prisma, id),
    ]);
    if (!payload) return apiError(404, "not_found", "Lesson not found.");

    await recordLessonDownload(prisma, {
      userId: user.id,
      clientDeviceId: deviceId,
      lessonId: id,
      contentVersion: lesson.contentVersion,
    });

    // The level's candidate set is sent once per device, not with every lesson (D-113).
    const shared = shareCandidates(payload, heldSetIds(body.candidateSets));
    return NextResponse.json({
      lessonId: lesson.id,
      title: lesson.title,
      contentVersion: lesson.contentVersion,
      payload: shared.payload,
      candidateSet: shared.candidateSet,
      characters,
    });
  },
);
