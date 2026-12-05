import type { Metadata } from "next";
import Link from "next/link";
import { PenLine, Search } from "lucide-react";
import { LibraryTabs } from "@/components/characters/library-tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { requireUser } from "@/lib/auth/session";
import { prisma } from "@/lib/database/prisma";
import {
  getCharacterLibrary,
  WEAK_ROUND_SIZE,
  type LibraryCharacter,
} from "@/features/learning/library";
import {
  LIBRARY_FILTER_LABELS,
  LIBRARY_FILTERS,
  normalizeQuery,
  parseLibraryFilter,
  type LibraryFilter,
} from "@/features/learning/library-rules";
import { cn } from "@/lib/utilities/cn";

export const metadata: Metadata = { title: "Characters" };

const LEVEL_LABEL = {
  NEW: "New",
  LEARNING: "Learning",
  FAMILIAR: "Familiar",
  MASTERED: "Mastered",
} as const;

function href(q: string, filter: LibraryFilter, page = 1) {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (filter !== "all") params.set("filter", filter);
  if (page > 1) params.set("page", String(page));
  const s = params.toString();
  return s ? `/characters?${s}` : "/characters";
}

function Status({ c }: { c: LibraryCharacter }) {
  return (
    <span className="flex flex-wrap justify-center gap-1">
      <Badge variant={c.level === "MASTERED" ? "default" : "muted"}>
        {LEVEL_LABEL[c.level ?? "NEW"]}
      </Badge>
      {c.due ? <Badge variant="warning">Due</Badge> : null}
      {c.needsWork ? <Badge variant="danger">Needs work</Badge> : null}
    </span>
  );
}

/** Character library (sprint batch C): search and filter every character the learner can see. */
export default async function CharactersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; filter?: string; page?: string }>;
}) {
  const user = await requireUser();
  const params = await searchParams;
  const q = normalizeQuery(params.q);
  const filter = parseLibraryFilter(params.filter);
  const requested = Number.parseInt(params.page ?? "1", 10);
  const { total, matched, page, pageCount, characters } = await getCharacterLibrary(
    prisma,
    user.id,
    { query: q, filter, page: Number.isFinite(requested) ? Math.min(requested, 10_000) : 1 },
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <LibraryTabs current="/characters" />
        <h1 className="text-3xl font-black">Characters</h1>
        <p className="text-muted-foreground">
          Every character in the published lessons, with how well you know it. Search by character,
          pinyin (tones optional) or meaning.
        </p>
      </div>

      <form role="search" className="flex gap-2" action="/characters">
        <label htmlFor="library-q" className="sr-only">
          Search characters
        </label>
        <Input
          id="library-q"
          name="q"
          defaultValue={q}
          maxLength={40}
          placeholder="好, hao or good"
          autoComplete="off"
        />
        {filter !== "all" ? <input type="hidden" name="filter" value={filter} /> : null}
        <Button type="submit" variant="secondary" size="icon" aria-label="Search">
          <Search aria-hidden />
        </Button>
      </form>

      <nav aria-label="Filter characters">
        <ul className="flex flex-wrap gap-2">
          {LIBRARY_FILTERS.map((f) => (
            <li key={f}>
              <Link
                href={href(q, f)}
                aria-current={f === filter ? "page" : undefined}
                className={cn(
                  "border-border inline-flex min-h-11 items-center rounded-full border-2 px-4 text-sm font-bold",
                  f === filter
                    ? "border-primary bg-accent text-accent-foreground"
                    : "bg-surface hover:bg-surface-muted text-muted-foreground",
                )}
              >
                {LIBRARY_FILTER_LABELS[f]}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {filter === "needs-work" && matched > 0 ? (
        <Button asChild className="self-start">
          <Link href="/practice/weak">
            <PenLine aria-hidden /> Practise up to {WEAK_ROUND_SIZE} of them
          </Link>
        </Button>
      ) : null}

      <p className="text-muted-foreground text-sm" role="status">
        {matched} of {total} character{total === 1 ? "" : "s"}
        {pageCount > 1 ? ` · page ${page} of ${pageCount}` : ""}
      </p>

      {total === 0 ? (
        <Card>
          <CardTitle>No characters yet</CardTitle>
          <CardDescription>No lessons are published yet. Check back soon.</CardDescription>
        </Card>
      ) : matched === 0 ? (
        <Card>
          <CardTitle>Nothing matches</CardTitle>
          <CardDescription>
            {filter === "needs-work"
              ? "No character needs extra work right now. Characters you often miss when writing from memory show up here."
              : filter === "due"
                ? "Nothing is due for review right now."
                : "Try another search or filter."}
          </CardDescription>
          {q || filter !== "all" ? (
            <Button asChild variant="secondary" size="sm" className="mt-3">
              <Link href="/characters">Show all characters</Link>
            </Button>
          ) : null}
        </Card>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {characters.map((c) => (
            <li key={c.id}>
              <Link
                href={`/characters/${encodeURIComponent(c.hanzi)}`}
                className="border-border bg-surface hover:bg-surface-muted focus-visible:outline-primary flex h-full flex-col items-center gap-1 rounded-[var(--radius-card)] border-2 p-3 text-center"
              >
                <span lang="zh" className="hanzi text-4xl">
                  {c.hanzi}
                </span>
                <span className="font-bold">{c.pinyin}</span>
                <span className="text-muted-foreground line-clamp-2 text-sm">{c.meaning}</span>
                <Status c={c} />
              </Link>
            </li>
          ))}
        </ul>
      )}

      {pageCount > 1 ? (
        <nav aria-label="Pages" className="flex items-center justify-between gap-2">
          {page > 1 ? (
            <Button asChild variant="secondary" size="sm">
              <Link href={href(q, filter, page - 1)} rel="prev">
                Previous
              </Link>
            </Button>
          ) : (
            <span />
          )}
          {page < pageCount ? (
            <Button asChild variant="secondary" size="sm">
              <Link href={href(q, filter, page + 1)} rel="next">
                Next
              </Link>
            </Button>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}
