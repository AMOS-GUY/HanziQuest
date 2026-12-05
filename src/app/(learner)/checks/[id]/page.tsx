import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CheckForm } from "@/components/checks/check-form";
import { requireUser } from "@/lib/auth/session";
import { prisma } from "@/lib/database/prisma";
import { DomainError } from "@/features/administration/services";
import { getCheckResult, getOpenCheck } from "@/features/assessment/practice-check";
import { QUESTION_KIND_LABELS } from "@/features/assessment/practice-check-rules";
import { cn } from "@/lib/utilities/cn";

export const metadata: Metadata = { title: "Practice check" };

async function load(userId: string, id: string) {
  try {
    return { open: await getOpenCheck(prisma, userId, id) };
  } catch (error) {
    if (!(error instanceof DomainError)) throw error;
  }
  try {
    return { result: await getCheckResult(prisma, userId, id) };
  } catch (error) {
    if (error instanceof DomainError) notFound();
    throw error;
  }
}

export default async function CheckPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (id.length > 64) notFound();
  const { open, result } = await load(user.id, id);

  if (open)
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-3xl font-black">Practice check</h1>
        <p className="text-muted-foreground text-sm">
          Not an exam: no XP, no level, and your reviews don&apos;t change.
        </p>
        <CheckForm checkId={open.id} questions={open.questions} secondsLeft={open.secondsLeft} />
      </div>
    );

  const r = result!;
  const missed = [...new Set(r.items.filter((i) => !i.correct).map((i) => i.hanzi))];
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-3xl font-black">
          {r.correct}/{r.total} correct
        </h1>
        {r.overTime ? (
          <p className="text-muted-foreground text-sm">Submitted after the time limit.</p>
        ) : null}
      </div>

      <section aria-labelledby="by-kind">
        <h2 id="by-kind" className="mb-3 text-xl font-extrabold">
          By question type
        </h2>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {r.byKind.map((k) => (
            <li key={k.kind}>
              <Card className="h-full p-4">
                <p className="text-2xl font-black">
                  {k.correct}/{k.total}
                </p>
                <p className="text-muted-foreground text-sm">{QUESTION_KIND_LABELS[k.kind]}</p>
              </Card>
            </li>
          ))}
        </ul>
      </section>

      {missed.length > 0 ? (
        <section aria-labelledby="revise">
          <h2 id="revise" className="mb-1 text-xl font-extrabold">
            Worth revising
          </h2>
          <p className="text-muted-foreground mb-3 text-sm">
            Open a character to see its strokes, tones and your writing history.
          </p>
          <ul className="flex flex-wrap gap-2" aria-label="Characters to revise">
            {missed.map((hanzi) => (
              <li key={hanzi}>
                <Link
                  href={`/characters/${encodeURIComponent(hanzi)}`}
                  className="border-border bg-surface hover:bg-surface-muted flex min-h-11 min-w-11 items-center justify-center rounded-2xl border-2 px-3"
                >
                  <span lang="zh" className="hanzi text-2xl">
                    {hanzi}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="answers">
        <h2 id="answers" className="mb-3 text-xl font-extrabold">
          Answers
        </h2>
        <ol className="flex flex-col gap-2">
          {r.items.map((item, i) => (
            <li
              key={i}
              className={cn(
                "border-border flex items-start gap-3 rounded-2xl border-2 p-3",
                item.correct ? "bg-surface" : "bg-surface-muted",
              )}
            >
              {item.correct ? (
                <CheckCircle2 className="text-primary mt-0.5 size-5 shrink-0" aria-hidden />
              ) : (
                <XCircle className="mt-0.5 size-5 shrink-0 text-[#c92a2a]" aria-hidden />
              )}
              <div>
                <p className="font-bold">
                  <span className="sr-only">{item.correct ? "Correct: " : "Wrong: "}</span>
                  {QUESTION_KIND_LABELS[item.kind]}:{" "}
                  <span
                    lang={item.kind === "hanzi" ? undefined : "zh"}
                    className={item.kind === "hanzi" ? undefined : "hanzi"}
                  >
                    {item.prompt}
                  </span>
                </p>
                <p className="text-sm">
                  Answer:{" "}
                  <span lang={item.kind === "hanzi" ? "zh" : undefined}>{item.correctAnswer}</span>
                  {!item.correct ? (
                    <>
                      {" "}
                      · you chose{" "}
                      <span lang={item.kind === "hanzi" ? "zh" : undefined}>
                        {item.chosen ?? "nothing"}
                      </span>
                    </>
                  ) : null}
                </p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <Button asChild size="lg" className="self-start">
        <Link href="/checks">Back to practice checks</Link>
      </Button>
    </div>
  );
}
