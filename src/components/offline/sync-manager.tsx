"use client";

import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { CircleCheck, CloudOff, RefreshCcw } from "lucide-react";
import { getDb, getMeta } from "@/features/offline/client/db";
import { adoptAccount } from "@/features/offline/client/account";
import { compactDownloads } from "@/features/offline/client/candidate-sets";
import { flushOutbox, recoverAbandoned } from "@/features/offline/client/sync";
import { SENDING_STALE_MS } from "@/features/offline/drafts";

const RETRY_MS = 60_000;

/** Registers the service worker (production only). */
function useServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
  }, []);
}

export function useOnline() {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return online;
}

/**
 * Keeps the offline outbox moving: uploads queued practice when the app opens, when the
 * connection returns and periodically while anything is waiting. Shows a small status pill.
 */
export function SyncManager({ userId }: { userId: string }) {
  useServiceWorker();
  const online = useOnline();
  const counts = useLiveQuery(async () => {
    const db = getDb();
    if (!db) return { pending: 0, rejected: 0, sending: 0, signedOut: false };
    const [rows, stop] = await Promise.all([
      db.outbox.where("userId").equals(userId).toArray(),
      getMeta(`syncStop:${userId}`),
    ]);
    return {
      pending: rows.filter((r) => r.status === "pending").length,
      rejected: rows.filter((r) => r.status === "rejected").length,
      sending: rows.filter((r) => r.status === "sending").length,
      signedOut: stop === "signed-out",
    };
  }, [userId]);
  const pending = counts?.pending ?? 0;
  const sending = counts?.sending ?? 0;

  // Attempts a closed or crashed tab was still sending are queued once they are stale (D-110).
  useEffect(() => {
    if (sending === 0) return;
    const recover = () => void recoverAbandoned(userId).catch(() => undefined);
    recover();
    const timer = window.setInterval(recover, SENDING_STALE_MS / 3);
    return () => window.clearInterval(timer);
  }, [sending, userId]);
  // Shown for a few seconds after the server confirmed an upload, never before.
  const [synced, setSynced] = useState(false);
  useEffect(() => {
    if (!synced) return;
    const timer = window.setTimeout(() => setSynced(false), 5_000);
    return () => window.clearTimeout(timer);
  }, [synced]);

  useEffect(() => {
    // Downloads stored before D-113 move their candidates into shared sets once adopted.
    void adoptAccount(userId)
      .then(() => compactDownloads(userId))
      .catch(() => undefined);
  }, [userId]);

  useEffect(() => {
    if (!online || pending === 0) return;
    const flush = () =>
      void flushOutbox(userId).then((r) => {
        if (r.sent > 0 && !r.interrupted) setSynced(true);
      });
    flush();
    const timer = window.setInterval(flush, RETRY_MS);
    return () => window.clearInterval(timer);
  }, [online, pending, userId]);

  if (online && pending === 0 && !counts?.rejected && !synced) return null;
  return (
    <div
      role="status"
      className="bg-surface border-border fixed top-[max(0.75rem,env(safe-area-inset-top))] right-3 z-50 flex items-center gap-2 rounded-full border-2 px-3 py-1.5 text-xs font-bold shadow-sm"
    >
      {!online ? (
        <>
          <CloudOff className="size-4" aria-hidden />
          Offline{pending > 0 ? ` · ${pending} saved on this device` : ""}
        </>
      ) : pending > 0 && counts?.signedOut ? (
        <>
          <CloudOff className="size-4" aria-hidden />
          Sign in to sync {pending}
        </>
      ) : pending > 0 ? (
        <>
          <RefreshCcw className="size-4 motion-safe:animate-spin" aria-hidden />
          Syncing {pending}…
        </>
      ) : counts?.rejected ? (
        <>
          {counts.rejected} item{counts.rejected === 1 ? "" : "s"} couldn&apos;t be synced
        </>
      ) : (
        <>
          <CircleCheck className="size-4" aria-hidden />
          Synced
        </>
      )}
    </div>
  );
}
