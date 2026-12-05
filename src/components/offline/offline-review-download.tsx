"use client";

import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { CircleCheck, Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getDb } from "@/features/offline/client/db";
import { downloadReviewPack, removeReviewPack } from "@/features/offline/client/sync";

/** Download, refresh or remove this round of reviews for offline practice (D-104). */
export function OfflineReviewDownload({ userId }: { userId: string }) {
  const stored = useLiveQuery(
    async () => (await getDb()?.reviewPacks.get(userId)) ?? null,
    [userId],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const download = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await downloadReviewPack(userId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Download failed.");
    } finally {
      setBusy(false);
    }
  };

  if (stored === undefined) return null;
  const items = stored?.payload.exercises.length ?? 0;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      {stored ? (
        <>
          <span className="text-primary flex items-center gap-1 font-bold">
            <CircleCheck className="size-4" aria-hidden /> {items} review
            {items === 1 ? "" : "s"} available offline
          </span>
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => void download()}>
            {busy ? <Loader2 className="animate-spin" aria-hidden /> : null}
            Download a fresh round
          </Button>
          <Button variant="ghost" size="sm" onClick={() => void removeReviewPack(userId)}>
            Remove download
          </Button>
        </>
      ) : (
        <Button variant="secondary" size="sm" disabled={busy} onClick={() => void download()}>
          {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Download aria-hidden />}
          Download this round for offline
        </Button>
      )}
      {error ? (
        <span role="alert" className="text-danger font-bold">
          {error}
        </span>
      ) : null}
    </div>
  );
}
