import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  Circle,
  Flag,
  Flame,
  ListChecks,
  PartyPopper,
  PenLine,
  RefreshCcw,
  Target,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { ProgressBar } from "@/components/ui/progress-bar";
import { requireUser } from "@/lib/auth/session";
import { getLearnerPath } from "@/features/curriculum/queries";
import { prisma } from "@/lib/database/prisma";
import { nextReviewText } from "@/features/progress/next-review";
import { getProgressSummary } from "@/features/progress/queries";
import { getPracticeSuggestions } from "@/features/learning/library";
import { levelForXp } from "@/features/progress/levels";
import { challengeProgress, getDayAndWeek, todaysPlan } from "@/features/learning/plan";

export const metadata: Metadata = { title: "Home" };

function greeting(timezone: string) {
  let hour = new Date().getUTCHours();
  try {
    hour = Number(
      new Intl.DateTimeFormat("en-GB", {
        hour: "numeric",
        hourCycle: "h23",
        timeZone: timezone,
      }).format(new Date()),
    );
  } catch {
    // Invalid stored timezone: fall back to UTC.
  }
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

export default async function HomePage() {
  const user = await requireUser();
  const timezone = user.profile?.timezone ?? "UTC";
  const [{ next, completed, total }, summary, weak, dayAndWeek] = await Promise.all([
    getLearnerPath(user.id),
    getProgressSummary(prisma, user.id),
    getPracticeSuggestions(prisma, user.id, 5),
    getDayAndWeek(prisma, user.id, timezone),
  ]);
  const plan = todaysPlan({
    dueNow: summary.dueNow,
    reviewsToday: dayAndWeek.today.reviews,
    nextLesson: next ? { id: next.id, title: next.title } : null,
    lessonsToday: dayAndWeek.today.lessons,
    needsWork: weak.length,
    goalMet: summary.today.goalMet,
  });
  const challenges = challengeProgress(dayAndWeek.week);
  const name = user.profile?.displayName ?? user.name ?? "learner";

  return (
    <div className="flex flex-col gap-6">
      <section>
        <h1 className="text-3xl font-black">
          {greeting(timezone)}, {name}
        </h1>
        <p className="text-muted-foreground">
          Level {levelForXp(summary.xpTotal).level} · Ready to write some characters?
        </p>
      </section>

      {total === 0 ? (
        <Card>
          <CardTitle>No lessons yet</CardTitle>
          <CardDescription>No lessons are published yet. Check back soon.</CardDescription>
        </Card>
      ) : next ? (
        <Card className="border-primary/30 bg-accent flex flex-col gap-4">
          <div>
            <CardTitle>{completed === 0 ? "Start learning" : "Continue learning"}</CardTitle>
            <CardDescription className="text-accent-foreground">
              Next up: “{next.title}”
            </CardDescription>
          </div>
          <div className="flex items-center gap-3">
            <ProgressBar value={completed} max={total} label="HSK 1 lessons completed" />
            <span className="text-accent-foreground text-sm font-bold whitespace-nowrap">
              {completed}/{total}
            </span>
          </div>
          <Button asChild className="self-start">
            <Link href={`/learn/${next.id}`}>
              {completed === 0 ? "Start" : "Continue"} <ArrowRight aria-hidden />
            </Link>
          </Button>
        </Card>
      ) : (
        <Card className="border-primary/30 bg-accent flex items-start gap-3">
          <PartyPopper className="text-primary mt-0.5 size-6 shrink-0" aria-hidden />
          <div>
            <CardTitle>All {total} lessons done</CardTitle>
            <CardDescription className="text-accent-foreground">
              You&apos;ve finished every published lesson. Practise any lesson again from the
              learning path.
            </CardDescription>
          </div>
        </Card>
      )}

      {total > 0 ? (
        <Card className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <ListChecks className="text-primary size-5" aria-hidden />
            <CardTitle className="text-base">Today&apos;s plan</CardTitle>
            <span className="text-muted-foreground ml-auto text-sm font-bold">
              {plan.filter((s) => s.done).length}/{plan.length} done
            </span>
          </div>
          <ol className="flex flex-col gap-1" aria-label="Today's plan">
            {plan.map((step) => {
              const Icon = step.done ? CheckCircle2 : Circle;
              const body = (
                <>
                  <Icon
                    className={step.done ? "text-primary size-5" : "text-muted-foreground size-5"}
                    aria-hidden
                  />
                  <span
                    className={step.done ? "text-muted-foreground line-through" : "font-semibold"}
                  >
                    {step.label}
                  </span>
                  <span className="sr-only">{step.done ? " (done)" : " (to do)"}</span>
                </>
              );
              return (
                <li key={step.key}>
                  {step.href && !step.done ? (
                    <Link
                      href={step.href}
                      className="hover:bg-surface-muted flex min-h-11 items-center gap-2 rounded-xl px-2"
                    >
                      {body}
                      <ArrowRight className="ml-auto size-4" aria-hidden />
                    </Link>
                  ) : (
                    <div className="flex min-h-11 items-center gap-2 px-2">{body}</div>
                  )}
                </li>
              );
            })}
          </ol>
        </Card>
      ) : null}

      <section aria-label="Today" className="grid gap-3 sm:grid-cols-2">
        <Card className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <Target className="text-primary size-5" aria-hidden />
            <CardTitle className="text-base">Daily goal</CardTitle>
            <span className="ml-auto text-sm font-bold">
              {summary.today.xp}/{summary.today.goal} XP
            </span>
          </div>
          <ProgressBar value={summary.today.xp} max={summary.today.goal} label="Daily goal" />
          <div className="flex items-center gap-1.5 text-sm font-bold">
            <Flame className="size-4 text-[#d9480f]" aria-hidden />
            {summary.streak.current > 0
              ? `${summary.streak.current}-day streak`
              : "Practise today to start a streak"}
          </div>
        </Card>
        <Card className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <RefreshCcw className="text-primary size-5" aria-hidden />
            <CardTitle className="text-base">Review</CardTitle>
          </div>
          <CardDescription>
            {summary.dueNow > 0
              ? `${summary.dueNow} character${summary.dueNow === 1 ? "" : "s"} ready to review.`
              : summary.dueNext
                ? // M15-d: say when to come back, from the existing schedule.
                  `Nothing due right now. Your next review is ${nextReviewText(
                    summary.dueNext,
                    new Date(),
                    user.profile?.timezone ?? "UTC",
                  )}.`
                : "Nothing to review yet. Characters you write in a lesson come back here."}
          </CardDescription>
          {summary.dueNow > 0 ? (
            <Button asChild size="sm" variant="secondary" className="self-start">
              <Link href="/review">Review now</Link>
            </Button>
          ) : null}
        </Card>
      </section>

      {weak.length > 0 ? (
        <Card className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <PenLine className="text-primary size-5" aria-hidden />
            <CardTitle className="text-base">Worth another try</CardTitle>
          </div>
          <CardDescription>
            You often miss these when writing from memory, or your last try had stroke order
            problems. A little extra practice helps.
          </CardDescription>
          <ul className="flex flex-wrap gap-2" aria-label="Characters that need work">
            {weak.map((c) => (
              <li key={c.id}>
                <Link
                  href={`/characters/${encodeURIComponent(c.hanzi)}`}
                  className="border-border bg-surface hover:bg-surface-muted flex min-h-11 items-baseline gap-2 rounded-2xl border-2 px-3 py-2"
                >
                  <span lang="zh" className="hanzi text-2xl">
                    {c.hanzi}
                  </span>
                  <span className="text-muted-foreground text-sm">{c.pinyin}</span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm">
              <Link href="/practice/weak">
                <PenLine aria-hidden /> Practise these
              </Link>
            </Button>
            <Button asChild size="sm" variant="secondary">
              <Link href="/characters?filter=needs-work">See all that need work</Link>
            </Button>
          </div>
        </Card>
      ) : null}
      {total > 0 ? (
        <section aria-labelledby="this-week">
          <h2 id="this-week" className="mb-1 flex items-center gap-2 text-xl font-extrabold">
            <Flag className="size-5" aria-hidden /> This week
          </h2>
          <p className="text-muted-foreground mb-3 text-sm">
            Challenges reset every Monday. They are just for you: no XP or rewards.
          </p>
          <ul className="grid gap-3 sm:grid-cols-3">
            {challenges.map((c) => (
              <li key={c.key}>
                <Card className="flex h-full flex-col gap-2 p-4">
                  <p className="flex items-center gap-2 font-bold">
                    {c.done ? <CheckCircle2 className="text-primary size-5" aria-hidden /> : null}
                    {c.title}
                    {c.done ? <span className="sr-only"> (done)</span> : null}
                  </p>
                  <ProgressBar value={c.value} max={c.target} label={c.title} />
                  <p className="text-muted-foreground text-sm">
                    {c.value}/{c.target} {c.unit}
                  </p>
                </Card>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
