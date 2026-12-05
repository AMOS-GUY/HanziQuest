import Link from "next/link";
import { Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { prisma } from "@/lib/database/prisma";
import { requirePagePermission } from "@/lib/auth/session";
import { lessonReadiness } from "@/features/curriculum/quality";
import { cn } from "@/lib/utilities/cn";
import { LessonStatusToggle } from "./lesson-status-toggle";

export const metadata = { title: "Lessons" };

const FILTERS = [
  { key: "all", label: "All" },
  { key: "published", label: "Published" },
  { key: "draft", label: "Drafts" },
  { key: "attention", label: "Needs attention" },
] as const;
type LessonFilter = (typeof FILTERS)[number]["key"];

function parseFilter(value: unknown): LessonFilter {
  return FILTERS.some((f) => f.key === value) ? (value as LessonFilter) : "all";
}

function href(q: string, filter: LessonFilter) {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (filter !== "all") params.set("filter", filter);
  const s = params.toString();
  return s ? `/admin/lessons?${s}` : "/admin/lessons";
}

export default async function AdminLessonsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; filter?: string }>;
}) {
  const user = await requirePagePermission("curriculum:read");
  const canPublish = user.permissions.has("curriculum:publish");
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 80) : "";
  const filter = parseFilter(params.filter);
  const lessonWhere = {
    ...(q ? { title: { contains: q, mode: "insensitive" as const } } : {}),
    ...(filter === "published"
      ? { status: "PUBLISHED" as const }
      : filter === "draft"
        ? { status: { not: "PUBLISHED" as const } }
        : {}),
  };
  const curricula = await prisma.curriculum.findMany({
    orderBy: { createdAt: "asc" },
    include: {
      levels: {
        orderBy: { level: "asc" },
        include: {
          units: {
            orderBy: { position: "asc" },
            include: {
              lessons: {
                where: lessonWhere,
                orderBy: { position: "asc" },
                include: {
                  _count: { select: { vocabulary: true, characters: true, exercises: true } },
                  exercises: {
                    where: { exercise: { status: "PUBLISHED" } },
                    select: { exercise: { select: { type: true } } },
                  },
                  characters: { where: { isNew: true }, select: { characterId: true } },
                },
              },
            },
          },
        },
      },
    },
  });

  if (curricula.length === 0) {
    return (
      <div>
        <h1 className="mb-2 text-3xl font-black">Lessons</h1>
        <p className="text-muted-foreground">
          No curriculum has been imported. Run `npm run content:import`.
        </p>
      </div>
    );
  }

  // Readiness uses the content-quality rule (lessonReadiness), so the list, the quality report
  // and the publish guard in setLessonStatus agree.
  const rows = curricula.map((c) => ({
    ...c,
    lessons: c.levels.flatMap((level) =>
      level.units.flatMap((unit) =>
        unit.lessons
          .map((lesson) => ({
            unit,
            lesson,
            readiness: lessonReadiness({
              publishedExerciseTypes: lesson.exercises.map((e) => e.exercise.type),
              newCharacters: lesson.characters.length,
            }),
          }))
          .filter((r) => filter !== "attention" || r.readiness.level !== "ready"),
      ),
    ),
  }));
  const shown = rows.reduce((n, c) => n + c.lessons.length, 0);

  return (
    <div>
      <h1 className="mb-2 text-3xl font-black">Lessons</h1>
      <p className="text-muted-foreground mb-4 text-sm">
        Readiness uses the same rules as{" "}
        <Link href="/admin/content-quality" className="font-bold underline">
          Content quality
        </Link>
        . A lesson without a published exercise can&apos;t be published.
      </p>

      <form role="search" className="mb-3 flex max-w-md gap-2" action="/admin/lessons">
        <label htmlFor="lessons-q" className="sr-only">
          Search lessons by title
        </label>
        <Input
          id="lessons-q"
          name="q"
          defaultValue={q}
          maxLength={80}
          placeholder="Lesson title"
          autoComplete="off"
        />
        {filter !== "all" ? <input type="hidden" name="filter" value={filter} /> : null}
        <Button type="submit" variant="secondary" size="icon" aria-label="Search">
          <Search aria-hidden />
        </Button>
      </form>

      <nav aria-label="Filter lessons" className="mb-4">
        <ul className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <li key={f.key}>
              <Link
                href={href(q, f.key)}
                aria-current={f.key === filter ? "page" : undefined}
                className={cn(
                  "border-border inline-flex min-h-11 items-center rounded-full border-2 px-4 text-sm font-bold",
                  f.key === filter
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

      <p className="text-muted-foreground mb-6 text-sm" role="status">
        {shown} lesson{shown === 1 ? "" : "s"}
      </p>

      {rows.map((c) => (
        <section key={c.id} className="mb-8">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-extrabold">{c.name}</h2>
            <Badge variant="muted">
              {c.framework} · {c.version}
            </Badge>
            <Badge variant={c.verification === "VERIFIED" ? "default" : "warning"}>
              {c.verification}
            </Badge>
          </div>
          <div
            role="region"
            aria-label="Lessons (scrolls sideways)"
            tabIndex={0}
            className="border-border bg-surface overflow-x-auto rounded-[var(--radius-card)] border-2"
          >
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-border text-muted-foreground border-b-2">
                <tr>
                  <th className="px-4 py-2">Unit / lesson</th>
                  <th className="px-4 py-2">Words</th>
                  <th className="px-4 py-2">Characters</th>
                  <th className="px-4 py-2">Exercises</th>
                  <th className="px-4 py-2">Version</th>
                  <th className="px-4 py-2">Readiness</th>
                  <th className="px-4 py-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {c.lessons.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="text-muted-foreground px-4 py-3">
                      No lessons match.
                    </td>
                  </tr>
                ) : null}
                {c.lessons.map(({ unit, lesson, readiness }) => (
                  <tr key={lesson.id} className="border-border border-b last:border-0">
                    <td className="px-4 py-2">
                      <span className="text-muted-foreground">{unit.title} › </span>
                      <Link
                        href={`/admin/lessons/${lesson.id}`}
                        className="font-bold hover:underline"
                      >
                        {lesson.title}
                      </Link>
                    </td>
                    <td className="px-4 py-2">{lesson._count.vocabulary}</td>
                    <td className="px-4 py-2">{lesson._count.characters}</td>
                    <td className="px-4 py-2">{lesson._count.exercises}</td>
                    <td className="px-4 py-2">v{lesson.contentVersion}</td>
                    <td className="px-4 py-2">
                      {readiness.level === "ready" ? (
                        <Badge>Ready</Badge>
                      ) : (
                        <span className="flex flex-col gap-1">
                          <Badge
                            variant={readiness.level === "blocked" ? "danger" : "warning"}
                            className="self-start"
                          >
                            {readiness.level === "blocked" ? "Can't publish" : "Check"}
                          </Badge>
                          <span className="text-muted-foreground text-xs">{readiness.message}</span>
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2">
                      {canPublish ? (
                        <LessonStatusToggle lessonId={lesson.id} status={lesson.status} />
                      ) : (
                        <Badge variant={lesson.status === "PUBLISHED" ? "default" : "muted"}>
                          {lesson.status}
                        </Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}
