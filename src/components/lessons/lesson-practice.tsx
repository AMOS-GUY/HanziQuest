"use client";

import { useCallback } from "react";
import type { PracticePayload } from "@/features/exercises/dto";
import { useOfflineRun } from "@/components/offline/use-offline-run";
import { PracticeRunner } from "./practice-runner";

/**
 * An online lesson that survives a reload or browser restart (D-110): the device remembers the
 * answered exercises and the server session (`runs`, kind "lesson-online") and the unfinished
 * drawing (`drafts`). The session is continued on the server only if it is still open, and the
 * server grades and rewards every attempt as before.
 */
export function LessonPractice({
  payload,
  lessonId,
  userId,
  contentVersion,
}: {
  payload: PracticePayload;
  lessonId: string;
  userId: string;
  contentVersion: number;
}) {
  const { resume, onProgress, finish } = useOfflineRun({
    userId,
    kind: "lesson-online",
    refId: lessonId,
    exerciseIds: payload.exercises.map((e) => e.id),
    contentVersion,
  });
  const done = useCallback(() => void finish(), [finish]);
  if (resume === undefined) return null;
  return (
    <PracticeRunner
      payload={payload}
      mode={{ kind: "lesson", lessonId, resumeSessionId: resume?.sessionId }}
      userId={userId}
      exitHref={`/learn/${lessonId}`}
      resume={resume ?? undefined}
      onProgress={onProgress}
      persist={{ context: `lesson:${lessonId}`, contentVersion }}
      onDone={done}
    />
  );
}
