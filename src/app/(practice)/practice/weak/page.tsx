import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { prisma } from "@/lib/database/prisma";
import { getWeakPracticeExerciseIds } from "@/features/learning/library";
import { getReviewPractice } from "@/features/learning/lesson-data";
import { PracticeRunner } from "@/components/lessons/practice-runner";

export const metadata: Metadata = { title: "Practise weak characters" };
export const dynamic = "force-dynamic";

/** A round of the learner's "needs work" characters (D-090), written from memory. */
export default async function WeakPracticePage() {
  const user = await requireUser();
  const ids = await getWeakPracticeExerciseIds(prisma, user.id);
  const payload = ids.length ? await getReviewPractice(ids) : null;
  if (!payload) redirect("/characters?filter=needs-work");
  return (
    <PracticeRunner
      payload={payload}
      mode={{ kind: "free" }}
      userId={user.id}
      exitHref="/characters?filter=needs-work"
    />
  );
}
