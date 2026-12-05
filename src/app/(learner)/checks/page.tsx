import type { Metadata } from "next";
import Link from "next/link";
import { ClipboardCheck } from "lucide-react";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { StartCheck } from "@/components/checks/start-check";
import { requireUser } from "@/lib/auth/session";
import { prisma } from "@/lib/database/prisma";
import { countReachedCharacters, listPracticeChecks } from "@/features/assessment/practice-check";
import { CHECK_MIN_CHARACTERS, CHECK_QUESTIONS } from "@/features/assessment/practice-check-rules";

export const metadata: Metadata = { title: "Practice checks" };

/** Practice checks (V3 D): low-stakes multiple choice on characters already learned. */
export default async function ChecksPage() {
  const user = await requireUser();
  const [reached, history] = await Promise.all([
    countReachedCharacters(prisma, user.id),
    listPracticeChecks(prisma, user.id),
  ]);
  const fmt = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: user.profile?.timezone ?? "UTC",
  });

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="flex items-center gap-2 text-3xl font-black">
          <ClipboardCheck className="text-primary size-7" aria-hidden /> Practice checks
        </h1>
        <p className="text-muted-foreground">
          {CHECK_QUESTIONS} quick multiple-choice questions on characters from lessons you have
          finished: meanings, pinyin, tones and characters. A way to see what has stuck.
        </p>
        <p className="text-muted-foreground mt-2 text-sm">
          This is not an HSK exam or a mock exam, and it gives no certificate or level. It
          doesn&apos;t change your XP, mastery or reviews. The content is provisional and
          hasn&apos;t been checked by a teacher yet.
        </p>
      </div>

      {reached >= CHECK_MIN_CHARACTERS ? (
        <StartCheck />
      ) : (
        <Card>
          <CardTitle className="text-base">Finish a lesson first</CardTitle>
          <CardDescription>
            A check needs at least {CHECK_MIN_CHARACTERS} characters you have learned. You have{" "}
            {reached} so far.
          </CardDescription>
          <Link href="/learn" className="text-primary mt-2 inline-block font-bold underline">
            Go to lessons
          </Link>
        </Card>
      )}

      <section aria-labelledby="history">
        <h2 id="history" className="mb-3 text-xl font-extrabold">
          Your checks
        </h2>
        {history.length === 0 ? (
          <p className="text-muted-foreground text-sm">No checks yet.</p>
        ) : (
          <ul className="flex flex-col gap-2" aria-label="Past checks">
            {history.map((c) => (
              <li key={c.id}>
                <Link
                  href={`/checks/${c.id}`}
                  className="border-border bg-surface hover:bg-surface-muted flex min-h-11 items-center justify-between gap-3 rounded-2xl border-2 px-4 py-2"
                >
                  <span className="font-bold">
                    {c.correct ?? 0}/{c.total}
                  </span>
                  <span className="text-muted-foreground text-sm">
                    {fmt.format(c.submittedAt!)}
                    {c.timed ? (c.overTime ? " · timed, over time" : " · timed") : ""}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
