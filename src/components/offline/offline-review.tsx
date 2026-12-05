"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { useLiveQuery } from "dexie-react-hooks";
import { Button } from "@/components/ui/button";
import { PracticeRunner } from "@/components/lessons/practice-runner";
import { getDb, type ReviewPack } from "@/features/offline/client/db";
import { getActiveAccount } from "@/features/offline/client/account";
import { removeReviewPack } from "@/features/offline/client/sync";
import { SyncManager } from "./sync-manager";

/**
 * Runs the downloaded review round from IndexedDB (D-104). Writing is graded on the device for
 * feedback only; the attempts are queued and graded again by the server when they sync, which
 * is when the schedule changes. A finished round is removed: download a fresh one when online.
 */
export function OfflineReview() {
  // Only the active account's round is usable; another account's is never shown.
  const stored = useLiveQuery(async () => {
    const owner = await getActiveAccount();
    if (!owner) return null;
    return (await getDb()?.reviewPacks.get(owner)) ?? null;
  }, []);
  // Held once loaded: finishing removes the stored round, and the summary must stay on screen.
  const [pack, setPack] = useState<ReviewPack | null>();
  if (pack === undefined && stored !== undefined) setPack(stored);
  const owner = pack?.userId;
  const done = useCallback(() => {
    if (owner) void removeReviewPack(owner);
  }, [owner]);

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
  return (
    <>
      <SyncManager userId={pack.userId} />
      <PracticeRunner
        payload={pack.payload}
        mode={{ kind: "review", sessionId: pack.sessionId }}
        userId={pack.userId}
        exitHref="/offline"
        onDone={done}
      />
    </>
  );
}
