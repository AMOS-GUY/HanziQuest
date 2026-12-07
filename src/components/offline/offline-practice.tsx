"use client";

import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useLiveQuery } from "dexie-react-hooks";
import { Button } from "@/components/ui/button";
import { PracticeRunner } from "@/components/lessons/practice-runner";
import { getDb } from "@/features/offline/client/db";
import { getActiveAccount } from "@/features/offline/client/account";
import { loadPayload } from "@/features/offline/client/candidate-sets";
import type { PracticePayload } from "@/features/exercises/dto";
import { SyncManager } from "./sync-manager";
import { useOfflineRun } from "./use-offline-run";

/** Runs a downloaded lesson from IndexedDB, continuing a run in progress (D-108). */
export function OfflinePractice() {
  const lessonId = useSearchParams().get("lesson") ?? "";
  // Only the active account's downloads are usable; another account's are never shown.
  const data = useLiveQuery(async () => {
    const [owner, found] = await Promise.all([getActiveAccount(), getDb()?.packages.get(lessonId)]);
    if (!found || !owner || found.userId !== owner) return null;
    // The candidates come from the shared set the package names (D-113).
    return { pkg: found, payload: (await loadPayload(found.userId, found.payload)).payload };
  }, [lessonId]);
  const pkg = data === undefined ? undefined : (data?.pkg ?? null);
  // Held per download: moving its candidates into a shared set (D-113) rewrites the stored
  // package, which mustn't hand the runner a new payload mid-lesson.
  const version = data ? `${data.pkg.contentVersion}:${data.pkg.downloadedAt}` : null;
  const [held, setHeld] = useState<{ version: string; payload: PracticePayload } | null>(null);
  if (data && version && held?.version !== version) setHeld({ version, payload: data.payload });
  const payload = held && held.version === version ? held.payload : data?.payload;
  const { resume, onProgress, finish } = useOfflineRun(
    pkg
      ? {
          userId: pkg.userId,
          kind: "lesson",
          refId: pkg.lessonId,
          exerciseIds: pkg.payload.exercises.map((e) => e.id),
          contentVersion: pkg.contentVersion,
        }
      : null,
  );

  if (pkg === undefined) return null;
  if (!pkg) {
    return (
      <div className="mx-auto flex max-w-md flex-col gap-4 py-10 text-center">
        <p>This lesson isn&apos;t downloaded on this device.</p>
        <Button asChild>
          <Link href="/offline">Back</Link>
        </Button>
      </div>
    );
  }
  if (resume === undefined || !payload) return null;
  return (
    <>
      <SyncManager userId={pkg.userId} />
      <PracticeRunner
        key={`${pkg.lessonId}:${pkg.contentVersion}`}
        payload={payload}
        mode={{ kind: "lesson", lessonId: pkg.lessonId }}
        userId={pkg.userId}
        exitHref="/offline"
        resume={resume ?? undefined}
        onProgress={onProgress}
        persist={{ context: `offline-lesson:${pkg.lessonId}`, contentVersion: pkg.contentVersion }}
        onDone={finish}
      />
    </>
  );
}
