"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useLiveQuery } from "dexie-react-hooks";
import { BookOpen, CloudOff, PenLine, RefreshCcw, Trash2 } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { getDb } from "@/features/offline/client/db";
import { getActiveAccount } from "@/features/offline/client/account";
import { lessonVersions, removeLesson, removeReviewPack } from "@/features/offline/client/sync";
import { approximateBytes, downloadState, formatBytes } from "@/features/offline/resume";
import { OfflineCapabilities } from "./offline-capabilities";
import { StorageStatus } from "./storage-status";
import { SyncPanel } from "./sync-panel";
import { SyncManager, useOnline } from "./sync-manager";

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** Offline landing page: downloads, runs in progress, what works offline and what's waiting to sync. */
export function OfflineHome() {
  const online = useOnline();
  const [userId, setUserId] = useState<string | null>();
  useEffect(() => {
    void getActiveAccount().then(setUserId);
  }, []);
  const data = useLiveQuery(async () => {
    const db = getDb();
    if (!db || !userId)
      return { packages: [], review: null, runs: [], characters: 0, sharedBytes: 0 };
    const [packages, review, runs, characters, sets] = await Promise.all([
      db.packages.where("userId").equals(userId).toArray(),
      db.reviewPacks.get(userId),
      db.runs.where("userId").equals(userId).toArray(),
      db.library.where("userId").equals(userId).count(),
      db.candidateSets.where("userId").equals(userId).toArray(),
    ]);
    // Handwriting data the downloads share (D-113), stored once and counted once.
    const sharedBytes = sets.reduce((total, s) => total + approximateBytes(s.characters), 0);
    return { packages, review: review ?? null, runs, characters, sharedBytes };
  }, [userId]);

  // When online, ask which downloads are outdated or withdrawn. Offline, nothing is claimed.
  const lessonIds = data?.packages.map((p) => p.lessonId).join(",") ?? "";
  const [versions, setVersions] = useState<Record<string, number | null> | null>(null);
  useEffect(() => {
    if (!online || !lessonIds) return;
    let cancelled = false;
    void lessonVersions(lessonIds.split(",")).then((v) => !cancelled && setVersions(v));
    return () => {
      cancelled = true;
    };
  }, [online, lessonIds]);

  const inProgress = (kind: "lesson" | "review", refId: string) =>
    data?.runs.some((r) => r.kind === kind && r.refId === refId) ?? false;

  return (
    <div className="mx-auto flex max-w-md flex-col gap-5 py-8">
      {userId ? <SyncManager userId={userId} /> : null}
      <div className="flex items-center gap-3">
        <Logo size={40} />
        <h1 className="text-2xl font-black">Offline practice</h1>
      </div>
      <Card className="flex items-start gap-3">
        <CloudOff className="text-muted-foreground mt-0.5 size-5 shrink-0" aria-hidden />
        <CardDescription>
          You can practise lessons and a review round you downloaded. Your answers are checked on
          this device and saved here, then checked again by the server and added to your progress
          when you&apos;re back online.
        </CardDescription>
      </Card>

      {userId ? <SyncPanel userId={userId} /> : null}

      {data?.review ? (
        <section aria-labelledby="offline-review">
          <h2 id="offline-review" className="mb-3 text-lg font-extrabold">
            Review
          </h2>
          <Card className="flex flex-col gap-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-bold">
                  {data.review.payload.exercises.length} character
                  {data.review.payload.exercises.length === 1 ? "" : "s"} to review
                </p>
                <p className="text-muted-foreground text-sm">
                  Downloaded {when(data.review.downloadedAt)} ·{" "}
                  {formatBytes(approximateBytes(data.review.payload))}
                  {inProgress("review", data.review.sessionId) ? " · in progress" : ""}
                </p>
              </div>
              <Button asChild size="sm">
                <Link href="/offline/review">
                  <RefreshCcw aria-hidden />
                  {inProgress("review", data.review.sessionId) ? "Continue" : "Review"}
                </Link>
              </Button>
            </div>
            <p className="text-muted-foreground text-sm">
              This round was fixed when you downloaded it. Characters that became due later
              aren&apos;t in it: download a fresh round on the Review page when you&apos;re online.
            </p>
            <Button
              size="sm"
              variant="ghost"
              className="self-start"
              onClick={() => void removeReviewPack(data.review!.userId)}
            >
              <Trash2 aria-hidden /> Remove this round
            </Button>
          </Card>
        </section>
      ) : null}

      <section aria-labelledby="downloaded">
        <h2 id="downloaded" className="mb-3 text-lg font-extrabold">
          Downloaded lessons
        </h2>
        {userId === null ? (
          <Card>
            <CardTitle className="text-base">Not signed in</CardTitle>
            <CardDescription>
              Sign in while online, then download lessons to practise them offline.
            </CardDescription>
          </Card>
        ) : !data ? null : data.packages.length === 0 ? (
          <Card>
            <CardTitle className="text-base">No lessons downloaded</CardTitle>
            <CardDescription>
              When you&apos;re online, open a lesson and choose “Download for offline”. On the
              Review page you can download a round of reviews too.
            </CardDescription>
          </Card>
        ) : (
          <ul className="flex flex-col gap-2">
            {data.packages.map((p) => {
              const state =
                online && versions && p.lessonId in versions
                  ? downloadState(p.contentVersion, versions[p.lessonId] ?? null)
                  : null;
              const running = inProgress("lesson", p.lessonId);
              return (
                <li key={p.lessonId}>
                  <Card className="flex flex-col gap-2 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-bold break-words">{p.title}</p>
                        <p className="text-muted-foreground text-sm">
                          {p.payload.exercises.length} exercises ·{" "}
                          {formatBytes(approximateBytes(p.payload))}
                          {running ? " · in progress" : ""}
                        </p>
                        <p className="text-muted-foreground text-sm">
                          Downloaded {when(p.downloadedAt)}
                        </p>
                      </div>
                      <Button asChild size="sm">
                        <Link href={`/offline/practice?lesson=${encodeURIComponent(p.lessonId)}`}>
                          <PenLine aria-hidden /> {running ? "Continue" : "Practise"}
                        </Link>
                      </Button>
                    </div>
                    {state === "outdated" ? (
                      <p className="text-sm font-bold">
                        This lesson changed since you downloaded it.{" "}
                        <Link
                          className="underline"
                          href={`/learn/${encodeURIComponent(p.lessonId)}`}
                        >
                          Open it to update the offline copy
                        </Link>
                        .
                      </p>
                    ) : state === "unavailable" ? (
                      <p className="text-sm font-bold">
                        This lesson is no longer available, so new results from it may be refused
                        when they sync. You can remove it.
                      </p>
                    ) : null}
                    <Button
                      size="sm"
                      variant="ghost"
                      className="self-start"
                      onClick={() => void removeLesson(p.lessonId)}
                    >
                      <Trash2 aria-hidden /> Remove download
                    </Button>
                  </Card>
                </li>
              );
            })}
          </ul>
        )}
        {userId && data && data.sharedBytes > 0 ? (
          <p className="text-muted-foreground mt-2 text-sm">
            Handwriting check data shared by your downloads: {formatBytes(data.sharedBytes)}, stored
            once.
          </p>
        ) : null}
        {userId ? (
          <p className="text-muted-foreground mt-2 text-sm">
            Removing a download keeps any results that are waiting to sync.
          </p>
        ) : null}
      </section>

      {userId && data && data.packages.length > 0 ? (
        <section aria-labelledby="offline-characters">
          <h2 id="offline-characters" className="mb-3 text-lg font-extrabold">
            Characters
          </h2>
          <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
            <p className="text-sm">
              {data.characters} character{data.characters === 1 ? "" : "s"} from your downloaded
              lessons. Search and look them up without a connection.
            </p>
            <Button asChild size="sm" variant="secondary">
              <Link href="/offline/characters">
                <BookOpen aria-hidden /> Characters
              </Link>
            </Button>
          </Card>
        </section>
      ) : null}

      {userId ? (
        <section aria-labelledby="storage" className="flex flex-col gap-2">
          <h2 id="storage" className="text-lg font-extrabold">
            Storage
          </h2>
          <StorageStatus />
        </section>
      ) : null}

      <OfflineCapabilities />

      <Button asChild variant="ghost">
        <Link href="/home">Try the full app</Link>
      </Button>
    </div>
  );
}
