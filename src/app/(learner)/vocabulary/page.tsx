import type { Metadata } from "next";
import Link from "next/link";
import { Search } from "lucide-react";
import { LibraryTabs } from "@/components/characters/library-tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { requireUser } from "@/lib/auth/session";
import { prisma } from "@/lib/database/prisma";
import { getWordList } from "@/features/learning/library";
import { normalizeQuery } from "@/features/learning/library-rules";

export const metadata: Metadata = { title: "Words" };

/** Word list (sprint batch C): every word in the published lessons, searchable. */
export default async function WordsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const user = await requireUser();
  const q = normalizeQuery((await searchParams).q);
  const { total, words } = await getWordList(prisma, user.id, { query: q });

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
        <Button type="submit" variant="secondary" size="icon" aria-label="Search">
          <Search aria-hidden />
        </Button>
      </form>

      <p className="text-muted-foreground text-sm" role="status">
        {words.length} of {total} word{total === 1 ? "" : "s"}
      </p>

      {total === 0 ? (
        <Card>
          <CardTitle>No words yet</CardTitle>
          <CardDescription>No lessons are published yet. Check back soon.</CardDescription>
        </Card>
      ) : words.length === 0 ? (
        <Card>
          <CardTitle>Nothing matches</CardTitle>
          <CardDescription>Try another search.</CardDescription>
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
                  {w.lessonDone ? <Badge>Lesson done</Badge> : null}
                  {w.provisional ? <Badge variant="warning">Provisional</Badge> : null}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
