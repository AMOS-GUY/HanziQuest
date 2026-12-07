"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { useLiveQuery } from "dexie-react-hooks";
import { Button } from "@/components/ui/button";
import { PracticeRunner } from "@/components/lessons/practice-runner";
import { getDb, type ReviewPack } from "@/features/offline/client/db";
import { getActiveAccount } from "@/features/offline/client/account";
import { loadPayload } from "@/features/offline/client/candidate-sets";
import type { PracticePayload } from "@/features/exercises/dto";
import { removeReviewPack } from "@/features/offline/client/sync";
import { SyncManager } from "./sync-manager";
import { useOfflineRun } from "./use-offline-run";

/**
 * Runs the downloaded review round from IndexedDB (D-104). Writing is graded on the device for
 * feedback only; the attempts are queued and graded again by the server when they sync, which
 * is when the schedule changes. A reload continues the round (D-108), so no character is queued
 * twice. A finished round is removed: download a fresh one when online.
 */
export function OfflineReview() {
  // Only the active account's round is usable; another account's is never shown.
  const stored = useLiveQuery(async () => {
    const owner = await getActiveAccount();
    if (!owner) return null;
    const found = await getDb()?.reviewPacks.get(owner);
    if (!found) return null;
    // The candidates come from the shared set the round names (D-113).
    return { ...found, payload: (await loadPayload(owner, found.payload)).payload };
  }, []);
  // Held once loaded: finishing removes the stored round, and the summary must stay on screen.
  const [pack, setPack] = useState<
    (Omit<ReviewPack, "payload"> & { payload: PracticePayload }) | null
  >();
  if (pack === undefined && stored !== undefined) setPack(stored);
  const { resume, onProgress, finish } = useOfflineRun(
    pack
      ? {
          userId: pack.userId,
          kind: "review",
          refId: pack.sessionId,
          exerciseIds: pack.payload.exercises.map((e) => e.id),
        }
      : null,
  );
  const owner = pack?.userId;
  // The runner shows the summary only once this settles, so the used-up round is gone before
  // the learner can leave (otherwise it could be opened and written a second time).
  const done = useCallback(
    () => (owner ? finish().then(() => removeReviewPack(owner)) : undefined),
    [owner, finish],
  );

  if (pack === undefined) return null;
  if (!pack) {
    return (
      <div className="mx-auto flex max-w-md flex-col gap-4 py-10 text-center">
        <p>No review is downloaded on this device.</p>
        <Button asChild>
          <Link href="/offline">Back</Link>
        </Button>
      </div>
    );
  }
  if (resume === undefined) return null;
  return (
    <>
      <SyncManager userId={pack.userId} />
      <PracticeRunner
        payload={pack.payload}
        mode={{ kind: "review", sessionId: pack.sessionId }}
        userId={pack.userId}
        exitHref="/offline"
        resume={resume ?? undefined}
        onProgress={onProgress}
        persist={{ context: `review:${pack.sessionId}` }}
        onDone={done}
      />
    </>
  );
}
