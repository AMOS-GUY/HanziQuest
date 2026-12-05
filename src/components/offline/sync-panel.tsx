"use client";

import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { CircleAlert, CircleCheck, Loader2, RefreshCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { getDb } from "@/features/offline/client/db";
import { dismissRejected, flushOutbox } from "@/features/offline/client/sync";
import { useOnline } from "./sync-manager";

type Outcome = { kind: "synced"; sent: number } | { kind: "interrupted" } | null;

/**
 * What this device still has to upload, and what the server refused (D-104). Counts come from
 * the local queue only: "synced" is shown only after the server confirmed the upload.
 */
export function SyncPanel({ userId }: { userId: string }) {
  const online = useOnline();
  const rows = useLiveQuery(
    async () => (await getDb()?.outbox.where("userId").equals(userId).sortBy("createdAt")) ?? [],
    [userId],
  );
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>(null);

  if (!rows) return null;
  const pending = rows.filter((r) => r.status === "pending").length;
  const rejected = rows.filter((r) => r.status === "rejected");
  if (pending === 0 && rejected.length === 0 && !outcome) return null;

  const syncNow = async () => {
    setBusy(true);
    setOutcome(null);
    try {
      const r = await flushOutbox(userId);
      setOutcome(r.interrupted ? { kind: "interrupted" } : { kind: "synced", sent: r.sent });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="sync-heading" className="flex flex-col gap-3">
      <h2 id="sync-heading" className="text-lg font-extrabold">
        Sync
      </h2>
      {pending > 0 ? (
        <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
          <p className="font-bold">
            {pending} result{pending === 1 ? "" : "s"} saved on this device, not synced yet.
          </p>
          <Button
            size="sm"
            variant="secondary"
            disabled={!online || busy}
            onClick={() => void syncNow()}
          >
            {busy ? <Loader2 className="animate-spin" aria-hidden /> : <RefreshCcw aria-hidden />}
            {online ? "Sync now" : "Sync when online"}
          </Button>
        </Card>
      ) : null}
      <div role="status" className="text-sm font-bold empty:hidden">
        {outcome?.kind === "synced" && pending === 0 ? (
          <span className="text-primary flex items-center gap-1">
            <CircleCheck className="size-4" aria-hidden /> Everything is synced.
          </span>
        ) : outcome?.kind === "interrupted" ? (
          <span className="flex items-center gap-1">
            <CircleAlert className="size-4" aria-hidden /> Couldn&apos;t reach the server. Your
            results are still saved here; try again later.
          </span>
        ) : null}
      </div>
      {rejected.length > 0 ? (
        <Card className="flex flex-col gap-2 p-4">
          <CardTitle className="text-base">
            {rejected.length} result{rejected.length === 1 ? "" : "s"} couldn&apos;t be added to
            your progress
          </CardTitle>
          <CardDescription>
            The server checked these and refused them, so trying again won&apos;t change the answer.
            Your other progress is not affected.
          </CardDescription>
          <ul className="flex flex-col gap-2">
            {rejected.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>
                  {r.type === "lesson.complete" ? "Lesson completion" : "Practice result"} from{" "}
                  {new Date(r.createdAt).toLocaleString(undefined, {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                  : {r.error ?? "Refused"}
                </span>
                <Button size="sm" variant="ghost" onClick={() => void dismissRejected(r.id)}>
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </section>
  );
}
