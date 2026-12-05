import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClock, CircleCheck, RefreshCcw, Repeat2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { OfflineReviewDownload } from "@/components/offline/offline-review-download";
import { requireUser } from "@/lib/auth/session";
import { prisma } from "@/lib/database/prisma";
import { getDueReviews, REVIEW_BATCH_SIZE } from "@/features/learning/sessions";
import { nextReviewText } from "@/features/progress/next-review";
import { getProgressSummary, getReviewForecast } from "@/features/progress/queries";
import { getReviewInsights, reviewAdvice } from "@/features/review/insights";

export const metadata: Metadata = { title: "Review" };

export default async function ReviewPage() {
  const user = await requireUser();
  const timezone = user.profile?.timezone ?? "UTC";
  const now = new Date();
  const [summary, due, forecast, insights] = await Promise.all([
    getProgressSummary(prisma, user.id, now),
    getDueReviews(prisma, user.id, now, 50),
    getReviewForecast(prisma, user.id, timezone, now),
    getReviewInsights(prisma, user.id, timezone, now),
  ]);
  const advice = reviewAdvice({
    dueNow: insights.dueNow,
    overdueLong: insights.overdueLong,
    repeatedMistakes: insights.repeatedMistakes.length,
    batchSize: REVIEW_BATCH_SIZE,
  });
  const remembered = insights.lastDays.reviews
    ? `${Math.round((insights.lastDays.remembered / insights.lastDays.reviews) * 100)}%`
    : "–";
  const maxCount = Math.max(1, ...forecast.map((f) => f.count));
  const placementChecks = due.filter((d) => d.kind === "placement").length;
  // Nothing due and nothing scheduled: a learner who hasn't written anything yet (M15-c).
  const nothingYet = due.length === 0 && !summary.dueNext;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-3xl font-black">Review</h1>
        <p className="text-muted-foreground">
          Write characters from memory just as you are about to forget them. Reviews are spaced
          further apart each time you remember.
        </p>
      </div>

      {due.length > 0 ? (
        <Card className="border-primary/30 bg-accent flex flex-col gap-4">
          <div className="flex items-start gap-3">
            <RefreshCcw className="text-primary mt-1 size-6 shrink-0" aria-hidden />
            <div>
              <CardTitle>
                {due.length} character{due.length === 1 ? "" : "s"} to review
              </CardTitle>
              <CardDescription className="text-accent-foreground">
                {due.length > REVIEW_BATCH_SIZE
                  ? `Reviews come in rounds of ${REVIEW_BATCH_SIZE}, the ones you are most likely to forget first.`
                  : "One short round."}
              </CardDescription>
              {advice ? <p className="text-accent-foreground mt-1 text-sm">{advice}</p> : null}
              {placementChecks > 0 ? (
                <p className="text-accent-foreground mt-1 text-sm">
                  Includes {placementChecks} character{placementChecks === 1 ? "" : "s"} from
                  lessons you tested out of. The placement check only asked for meanings, so write
                  each one once to confirm you can.
                </p>
              ) : null}
            </div>
          </div>
          <p lang="zh" className="hanzi text-accent-foreground text-3xl tracking-widest">
            {due
              .slice(0, REVIEW_BATCH_SIZE)
              .map((d) => d.hanzi)
              .join(" ")}
          </p>
          <Button asChild size="lg" className="self-start">
            <Link href="/practice/review">Start review</Link>
          </Button>
          <OfflineReviewDownload userId={user.id} />
        </Card>
      ) : nothingYet ? (
        <Card className="flex flex-col gap-4">
          <div>
            <CardTitle className="text-base">Nothing to review yet</CardTitle>
            <CardDescription>
              After you write characters in a lesson, they come back here a day or so later, just as
              you&apos;re about to forget them.
            </CardDescription>
          </div>
          <Button asChild className="self-start">
            <Link href="/learn">Start a lesson</Link>
          </Button>
        </Card>
      ) : (
        <Card className="flex items-start gap-3">
          <CircleCheck className="text-primary mt-0.5 size-6 shrink-0" aria-hidden />
          <div>
            <CardTitle className="text-base">You&apos;re all caught up</CardTitle>
            <CardDescription>
              Next review: {nextReviewText(summary.dueNext!, now, timezone)}.
            </CardDescription>
          </div>
        </Card>
      )}

      {nothingYet ? null : (
        <section aria-labelledby="review-stats">
          <h2 id="review-stats" className="mb-3 text-xl font-extrabold">
            Your reviews
          </h2>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <li>
              <Card className="h-full p-4">
                <p className="text-2xl font-black">{insights.dueNow}</p>
                <p className="text-muted-foreground text-sm">
                  Due now
                  {insights.overdueLong > 0 ? ` · ${insights.overdueLong} over a day late` : ""}
                </p>
              </Card>
            </li>
            <li>
              <Card className="h-full p-4">
                <p className="text-2xl font-black">{insights.streak}</p>
                <p className="text-muted-foreground text-sm">Review streak (days in a row)</p>
              </Card>
            </li>
            <li>
              <Card className="h-full p-4">
                <p className="text-2xl font-black">{insights.lastDays.reviews}</p>
                <p className="text-muted-foreground text-sm">
                  Reviews in the last {insights.lastDays.days} days
                </p>
              </Card>
            </li>
            <li>
              <Card className="h-full p-4">
                <p className="text-2xl font-black">{remembered}</p>
                <p className="text-muted-foreground text-sm">Remembered in those reviews</p>
              </Card>
            </li>
          </ul>
          {!due.length && advice ? (
            <p className="text-muted-foreground mt-3 text-sm">{advice}</p>
          ) : null}
        </section>
      )}

      {insights.repeatedMistakes.length > 0 ? (
        <section aria-labelledby="repeated">
          <h2 id="repeated" className="mb-1 flex items-center gap-2 text-xl font-extrabold">
            <Repeat2 className="size-5" aria-hidden /> Keeps slipping away
          </h2>
          <p className="text-muted-foreground mb-3 text-sm">
            You have forgotten these several times after learning them. Tracing one a few times,
            then writing it from memory, usually helps. Guided practice doesn&apos;t change your
            review schedule.
          </p>
          <ul className="flex flex-wrap gap-2" aria-label="Characters you keep forgetting">
            {insights.repeatedMistakes.map((c) => (
              <li key={c.characterId}>
                <Link
                  href={`/practice/character/${encodeURIComponent(c.hanzi)}`}
                  className="border-border bg-surface hover:bg-surface-muted flex min-h-11 items-baseline gap-2 rounded-2xl border-2 px-3 py-2"
                >
                  <span lang="zh" className="hanzi text-2xl">
                    {c.hanzi}
                  </span>
                  <span className="text-muted-foreground text-sm">forgotten {c.lapses} times</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {nothingYet ? null : (
        <section aria-labelledby="forecast">
          <h2 id="forecast" className="mb-3 flex items-center gap-2 text-xl font-extrabold">
            <CalendarClock className="size-5" aria-hidden /> Coming up
          </h2>
          <Card>
            <ol className="grid grid-cols-7 gap-2 text-center">
              {forecast.map((f, i) => (
                <li key={f.day} className="flex flex-col items-center gap-1">
                  <div className="flex h-20 w-full items-end" aria-hidden>
                    <div
                      className={f.count > 0 ? "bg-primary/70 w-full rounded-t-md" : "w-full"}
                      style={{ height: `${Math.round((f.count / maxCount) * 100)}%` }}
                    />
                  </div>
                  <span className="text-sm font-black">{f.count}</span>
                  <span className="text-muted-foreground text-[11px] font-bold">
                    {i === 0
                      ? "Today"
                      : new Intl.DateTimeFormat("en-GB", {
                          weekday: "short",
                          timeZone: "UTC",
                        }).format(new Date(`${f.day}T12:00:00Z`))}
                  </span>
                  <span className="sr-only">reviews due on {f.day}</span>
                </li>
              ))}
            </ol>
          </Card>
        </section>
      )}
    </div>
  );
}
