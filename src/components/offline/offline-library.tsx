"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useLiveQuery } from "dexie-react-hooks";
import { ArrowLeft, Search, Wifi } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StrokeOrderPlayer } from "@/components/characters/stroke-order-player";
import { ToneContours } from "@/components/pronunciation/tone-contours";
import { getDb, type LessonPackage } from "@/features/offline/client/db";
import { getActiveAccount } from "@/features/offline/client/account";
import { lessonVersions } from "@/features/offline/client/sync";
import {
  entryWords,
  MAX_LIBRARY_QUERY,
  searchLibrary,
  type LibraryEntry,
} from "@/features/offline/library";
import { downloadState, type DownloadState } from "@/features/offline/resume";
import { SyncManager, useOnline } from "./sync-manager";

/**
 * The offline character library (D-109): characters of this account's downloaded lessons, read
 * only from this device. Search by character, pinyin (tones optional) or meaning.
 */
export function OfflineLibrary() {
  const selected = useSearchParams().get("c");
  const online = useOnline();
  const [userId, setUserId] = useState<string | null>();
  useEffect(() => {
    void getActiveAccount().then(setUserId);
  }, []);
  const data = useLiveQuery(async () => {
    const db = getDb();
    if (!db || !userId) return { entries: [] as LibraryEntry[], packages: [] as LessonPackage[] };
    const [entries, packages] = await Promise.all([
      db.library.where("userId").equals(userId).toArray(),
      db.packages.where("userId").equals(userId).toArray(),
    ]);
    return { entries, packages };
  }, [userId]);

  // When online, mark lessons whose download is out of date or withdrawn. Offline: no claim.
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
  const states = useMemo(() => {
    const result = new Map<string, DownloadState>();
    if (!online || !versions) return result;
    for (const p of data?.packages ?? [])
      if (p.lessonId in versions)
        result.set(p.lessonId, downloadState(p.contentVersion, versions[p.lessonId] ?? null));
    return result;
  }, [online, versions, data?.packages]);

  if (userId === undefined || !data) return null;
  if (userId === null) {
    return (
      <Shell>
        <Card>
          <CardTitle className="text-base">Not signed in</CardTitle>
          <CardDescription>
            Sign in while online and download lessons; their characters appear here.
          </CardDescription>
        </Card>
      </Shell>
    );
  }
  const entry = selected ? data.entries.find((e) => e.hanzi === selected) : undefined;
  return (
    <Shell>
      <SyncManager userId={userId} />
      {selected ? (
        entry ? (
          <CharacterDetail entry={entry} packages={data.packages} states={states} />
        ) : (
          <Card>
            <CardTitle className="text-base">Not in your downloads</CardTitle>
            <CardDescription>
              <span lang="zh" className="hanzi">
                {selected}
              </span>{" "}
              isn&apos;t in a lesson downloaded on this device.
            </CardDescription>
            <Button asChild variant="secondary" size="sm" className="mt-3 self-start">
              <Link href="/offline/characters">All offline characters</Link>
            </Button>
          </Card>
        )
      ) : (
        <CharacterList entries={data.entries} packages={data.packages} />
      )}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto flex max-w-md flex-col gap-5 py-8">
      <div className="flex items-center gap-2">
        <Button asChild variant="ghost" size="icon" aria-label="Back to offline practice">
          <Link href="/offline">
            <ArrowLeft className="size-5" />
          </Link>
        </Button>
        <h1 className="text-2xl font-black">Offline characters</h1>
      </div>
      {children}
    </div>
  );
}

function CharacterList({
  entries,
  packages,
}: {
  entries: LibraryEntry[];
  packages: LessonPackage[];
}) {
  const [query, setQuery] = useState("");
  const results = useMemo(() => searchLibrary(entries, query), [entries, query]);
  const older = packages.filter((p) => !p.hasLibrary).length;
  return (
    <>
      <p className="text-muted-foreground text-sm">
        Characters from the lessons downloaded on this device. They are read from this device only.
      </p>
      {older > 0 ? (
        <Card className="p-4 text-sm">
          {older} downloaded lesson{older === 1 ? " was" : "s were"} saved before this library
          existed. Open {older === 1 ? "it" : "them"} online and choose “Update offline copy” or
          download again to add {older === 1 ? "its" : "their"} characters.
        </Card>
      ) : null}
      {entries.length === 0 ? (
        <Card>
          <CardTitle className="text-base">No characters yet</CardTitle>
          <CardDescription>
            When you&apos;re online, download a lesson and its characters appear here.
          </CardDescription>
        </Card>
      ) : (
        <>
          <div className="flex flex-col gap-1">
            <Label htmlFor="offline-search">Search</Label>
            <div className="relative">
              <Search
                className="text-muted-foreground pointer-events-none absolute top-3 left-3 size-5"
                aria-hidden
              />
              <Input
                id="offline-search"
                type="search"
                className="pl-10"
                placeholder="Character, pinyin or meaning"
                maxLength={MAX_LIBRARY_QUERY}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
          </div>
          <p role="status" className="text-muted-foreground text-sm">
            {results.length} of {entries.length} character{entries.length === 1 ? "" : "s"}
          </p>
          <ul className="grid grid-cols-2 gap-2" aria-label="Offline characters">
            {results.map((e) => (
              <li key={e.key}>
                <Link
                  href={`/offline/characters?c=${encodeURIComponent(e.hanzi)}`}
                  className="border-border bg-surface hover:bg-surface-muted flex items-center gap-3 rounded-2xl border-2 p-3"
                >
                  <span lang="zh" className="hanzi text-3xl">
                    {e.hanzi}
                  </span>
                  <span className="min-w-0 text-sm">
                    <span className="block font-bold">{e.pinyin}</span>
                    <span className="text-muted-foreground block truncate">{e.meaning}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {results.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              Nothing in your downloads matches. Search finds characters, pinyin (tones optional)
              and meanings.
            </p>
          ) : null}
        </>
      )}
    </>
  );
}

const STATE_NOTE: Record<Exclude<DownloadState, "current">, string> = {
  outdated: "your copy is out of date",
  unavailable: "no longer available",
};

function CharacterDetail({
  entry,
  packages,
  states,
}: {
  entry: LibraryEntry;
  packages: LessonPackage[];
  states: Map<string, DownloadState>;
}) {
  const strokes = useMemo(() => {
    for (const p of packages) {
      const data = p.payload.strokeData[entry.hanzi];
      if (data) return data;
    }
    return null;
  }, [packages, entry.hanzi]);
  const lessons = Object.keys(entry.lessons).map((id) => ({
    id,
    title: packages.find((p) => p.lessonId === id)?.title ?? "A downloaded lesson",
    state: states.get(id),
  }));
  const words = entryWords(entry);
  const stale = lessons.some((l) => l.state && l.state !== "current");

  return (
    <article className="flex flex-col gap-5" aria-labelledby="offline-character">
      <div className="text-center">
        <h2 id="offline-character" className="text-3xl font-black">
          <span lang="zh" className="hanzi">
            {entry.hanzi}
          </span>{" "}
          {entry.pinyin}
        </h2>
        <p className="text-muted-foreground">
          {entry.meaning}
          {entry.strokeCount ? ` · ${entry.strokeCount} strokes` : ""}
          {entry.pinyinAlternatives.length > 0
            ? ` · also ${entry.pinyinAlternatives.join(", ")}`
            : ""}
        </p>
        <p className="text-muted-foreground text-sm">
          {entry.traditional && entry.traditional !== entry.hanzi ? (
            <>
              Traditional:{" "}
              <span lang="zh-Hant" className="hanzi text-base">
                {entry.traditional}
              </span>
            </>
          ) : entry.traditional ? (
            "Same in traditional characters"
          ) : (
            "No traditional form recorded"
          )}
        </p>
        {entry.verification !== "VERIFIED" ? (
          <Badge variant="warning" className="mt-2">
            Provisional
          </Badge>
        ) : null}
      </div>

      <ToneContours pinyin={entry.pinyin} />

      {strokes ? (
        <StrokeOrderPlayer hanzi={entry.hanzi} data={strokes} />
      ) : (
        <Card className="text-muted-foreground text-center text-sm">
          {entry.hasStrokeData
            ? "Stroke order for this character isn't in your downloaded lessons. Open it online to see it."
            : "Stroke order data isn't available for this character."}
        </Card>
      )}

      {words.length > 0 ? (
        <section aria-labelledby="offline-words">
          <h3 id="offline-words" className="mb-2 text-lg font-extrabold">
            In your downloaded lessons
          </h3>
          <ul className="flex flex-col gap-1">
            {words.map((w) => (
              <li key={w.simplified} className="flex items-baseline gap-2">
                <span lang="zh" className="hanzi text-xl">
                  {w.simplified}
                </span>
                <span className="text-muted-foreground text-sm">
                  {w.pinyin} · {w.meaning}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="offline-from" className="text-sm">
        <h3 id="offline-from" className="mb-1 font-bold">
          From
        </h3>
        <ul className="text-muted-foreground flex flex-col gap-1">
          {lessons.map((l) => (
            <li key={l.id}>
              {l.title}
              {l.state && l.state !== "current" ? ` (${STATE_NOTE[l.state]})` : ""}
            </li>
          ))}
        </ul>
        <p className="text-muted-foreground mt-1">
          Downloaded{" "}
          {new Date(entry.updatedAt).toLocaleString(undefined, {
            dateStyle: "medium",
            timeStyle: "short",
          })}
          .{stale ? " Download the lesson again online to refresh it." : ""}
        </p>
      </section>

      <Card className="flex items-start gap-3 p-4 text-sm">
        <Wifi className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden />
        <div>
          <p className="font-bold">Needs a connection</p>
          <p className="text-muted-foreground">
            Pronunciation, your writing history, practising this character on its own and words from
            lessons you haven&apos;t downloaded.{" "}
            <Link className="underline" href={`/characters/${encodeURIComponent(entry.hanzi)}`}>
              Open it online
            </Link>
          </p>
        </div>
      </Card>

      <Button asChild variant="ghost">
        <Link href="/offline/characters">All offline characters</Link>
      </Button>
    </article>
  );
}
