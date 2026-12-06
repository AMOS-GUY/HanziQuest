import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/database/prisma";
import { handleApi, readJson } from "@/lib/api/respond";
import { rateLimitWrite, requireApiUser } from "@/lib/api/learner";
import { lessonVersions, MAX_VERSION_CHECK } from "@/features/offline/downloads";

const bodySchema = z.object({
  lessonIds: z.array(z.string().min(1).max(64)).min(1).max(MAX_VERSION_CHECK),
});

/**
 * POST /api/lessons/versions — the current content version of downloaded lessons (D-108), so
 * the offline page can say which downloads need updating. Null for lessons no longer available.
 */
export const POST = handleApi(async (request: Request) => {
  const user = await requireApiUser();
  const limited = await rateLimitWrite(user.id);
  if (limited) return limited;
  const { lessonIds } = bodySchema.parse(await readJson(request, 8_000));
  return NextResponse.json({ lessons: await lessonVersions(prisma, lessonIds) });
});
