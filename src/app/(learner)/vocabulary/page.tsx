import type { Metadata } from "next";
import Link from "next/link";
import { BookmarkCheck, Search } from "lucide-react";
import { LibraryTabs } from "@/components/characters/library-tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { requireUser } from "@/lib/auth/session";
import { prisma } from "@/lib/database/prisma";
import { getWordList } from "@/features/learning/library";
import { normalizeQuery } from "@/features/learning/library-rules";
import { cn } from "@/lib/utilities/cn";

function href(q: string, saved: boolean, page = 1) {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (saved) params.set("saved", "1");
  if (page > 1) params.set("page", String(page));
  const s = params.toString();
  return s ? `/vocabulary?${s}` : "/vocabulary";
}

export const metadata: Metadata = { title: "Words" };

/** Word list (sprint batch C): every word in the published lessons, searchable. */
export default async function WordsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; saved?: string; page?: string }>;
}) {
  const user = await requireUser();
  const params = await searchParams;
  const q = normalizeQuery(params.q);
  const savedOnly = params.saved === "1";
  const requested = Number.parseInt(params.page ?? "1", 10);
  const { total, savedCount, matched, page, pageCount, words } = await getWordList(
    prisma,
    user.id,
    { query: q, savedOnly, page: Number.isFinite(requested) ? Math.min(requested, 10_000) : 1 },
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <LibraryTabs current="/vocabulary" />
        <h1 className="text-3xl font-black">Words</h1>
        <p className="text-muted-foreground">
          Every word in the published lessons. Search by characters, pinyin (tones optional) or
          meaning.
        </p>
      </div>

      <form role="search" className="flex gap-2" action="/vocabulary">
        <label htmlFor="words-q" className="sr-only">
          Search words
        </label>
        <Input
          id="words-q"
          name="q"
          defaultValue={q}
          maxLength={40}
          placeholder="你好, ni hao or hello"
          autoComplete="off"
        />
        {savedOnly ? <input type="hidden" name="saved" value="1" /> : null}
        <Button type="submit" variant="secondary" size="icon" aria-label="Search">
          <Search aria-hidden />
        </Button>
      </form>

      <nav aria-label="Filter words">
        <ul className="flex flex-wrap gap-2">
          {[
            { saved: false, label: "All words" },
            { saved: true, label: `Saved (${savedCount})` },
          ].map((f) => (
            <li key={f.label}>
              <Link
                href={href(q, f.saved)}
                aria-current={f.saved === savedOnly ? "page" : undefined}
                className={cn(
                  "border-border inline-flex min-h-11 items-center rounded-full border-2 px-4 text-sm font-bold",
                  f.saved === savedOnly
                    ? "border-primary bg-accent text-accent-foreground"
                    : "bg-surface hover:bg-surface-muted text-muted-foreground",
                )}
              >
                {f.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <p className="text-muted-foreground text-sm" role="status">
        {matched} of {total} word{total === 1 ? "" : "s"}
        {pageCount > 1 ? ` · page ${page} of ${pageCount}` : ""}
      </p>

      {total === 0 ? (
        <Card>
          <CardTitle>No words yet</CardTitle>
          <CardDescription>No lessons are published yet. Check back soon.</CardDescription>
        </Card>
      ) : words.length === 0 ? (
        <Card>
          <CardTitle>
            {savedOnly && savedCount === 0 ? "No saved words yet" : "Nothing matches"}
          </CardTitle>
          <CardDescription>
            {savedOnly && savedCount === 0
              ? "Open a word and choose “Save word” to keep it here."
              : "Try another search."}
          </CardDescription>
          <Button asChild variant="secondary" size="sm" className="mt-3">
            <Link href="/vocabulary">Show all words</Link>
          </Button>
        </Card>
      ) : (
        <ul className="flex flex-col gap-2" aria-label="Words">
          {words.map((w) => (
            <li key={w.id}>
              <Link
                href={`/vocabulary/${w.id}`}
                className="border-border bg-surface hover:bg-surface-muted flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-2xl border-2 px-4 py-3"
              >
                <span lang="zh" className="hanzi text-2xl">
                  {w.simplified}
                </span>
                <span className="font-bold">{w.pinyin}</span>
                <span className="text-muted-foreground min-w-0 flex-1">{w.meaning}</span>
                <span className="flex gap-1">
                  {w.saved ? (
                    <Badge>
                      <BookmarkCheck className="size-3" aria-hidden /> Saved
                    </Badge>
                  ) : null}
                  {w.lessonDone ? <Badge>Lesson done</Badge> : null}
                  {w.provisional ? <Badge variant="warning">Provisional</Badge> : null}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {pageCount > 1 ? (
        <nav aria-label="Pages" className="flex items-center justify-between gap-2">
          {page > 1 ? (
            <Button asChild variant="secondary" size="sm">
              <Link href={href(q, savedOnly, page - 1)} rel="prev">
                Previous
              </Link>
            </Button>
          ) : (
            <span />
          )}
          {page < pageCount ? (
            <Button asChild variant="secondary" size="sm">
              <Link href={href(q, savedOnly, page + 1)} rel="next">
                Next
              </Link>
            </Button>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}
