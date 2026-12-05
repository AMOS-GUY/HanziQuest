import { Card, CardDescription } from "@/components/ui/card";
import type { LearnerStats } from "@/features/progress/learner-stats";
import { cn } from "@/lib/utilities/cn";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function longDate(day: string) {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(`${day}T12:00:00Z`));
}

function shortDate(day: string) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${day}T12:00:00Z`));
}

function percent(n: number, of: number) {
  return of > 0 ? `${Math.round((n / of) * 100)} %` : "–";
}

/**
 * Six-week activity calendar, weekly XP and recall accuracy (sprint batch E). Every number comes
 * from stored records; nothing is estimated.
 */
export function ActivitySection({ stats }: { stats: LearnerStats }) {
  const maxWeek = Math.max(1, ...stats.weeklyXp.map((w) => w.xp));
  const { all, reviews } = stats.recall;
  return (
    <>
      <section aria-labelledby="activity" className="flex flex-col gap-3">
        <h2 id="activity" className="text-xl font-extrabold">
          Last six weeks
        </h2>
        <Card className="flex flex-col gap-4">
          <p className="text-sm">
            Active on <strong>{stats.activeDays}</strong> day{stats.activeDays === 1 ? "" : "s"},
            daily goal met on <strong>{stats.goalDays}</strong>.
          </p>
          <table className="w-full table-fixed border-separate border-spacing-1 text-center">
            <caption className="sr-only">Practice calendar, weeks starting Monday</caption>
            <thead>
              <tr>
                {WEEKDAYS.map((d) => (
                  <th key={d} scope="col" className="text-muted-foreground text-xs font-bold">
                    {d}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {stats.calendar.map((week) => (
                <tr key={week[0]!.day}>
                  {week.map((d) => {
                    const label = d.future
                      ? `${longDate(d.day)}: still to come`
                      : `${longDate(d.day)}: ${d.xp} XP${d.goalMet ? ", goal met" : d.xp > 0 || d.exercises > 0 ? "" : ", no practice"}`;
                    return (
                      <td key={d.day}>
                        <span
                          title={label}
                          className={cn(
                            "mx-auto flex aspect-square max-w-10 items-center justify-center rounded-lg text-xs font-bold",
                            d.future
                              ? "border-border border-2 border-dashed"
                              : d.goalMet
                                ? "bg-primary text-primary-foreground"
                                : d.xp > 0 || d.exercises > 0
                                  ? "bg-accent text-accent-foreground"
                                  : "bg-surface-muted text-muted-foreground",
                            d.day === stats.today && "ring-primary ring-2 ring-offset-2",
                          )}
                        >
                          <span aria-hidden>{Number(d.day.slice(8))}</span>
                          <span className="sr-only">{label}</span>
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="text-muted-foreground flex flex-wrap gap-4 text-xs" aria-label="Key">
            <li className="flex items-center gap-1.5">
              <span className="bg-primary size-3 rounded" aria-hidden /> Goal met
            </li>
            <li className="flex items-center gap-1.5">
              <span className="bg-accent size-3 rounded" aria-hidden /> Practised
            </li>
            <li className="flex items-center gap-1.5">
              <span className="bg-surface-muted size-3 rounded" aria-hidden /> No practice
            </li>
          </ul>
          <div>
            <h3 className="mb-2 font-extrabold">XP per week</h3>
            <ol className="flex flex-col gap-1.5">
              {stats.weeklyXp.map((w) => (
                <li key={w.weekStart} className="flex items-center gap-3 text-sm">
                  <span className="text-muted-foreground w-24 shrink-0">
                    from {shortDate(w.weekStart)}
                  </span>
                  <span
                    className="bg-surface-muted h-3 flex-1 overflow-hidden rounded-full"
                    aria-hidden
                  >
                    <span
                      className="bg-primary block h-full rounded-full"
                      style={{ width: `${Math.round((w.xp / maxWeek) * 100)}%` }}
                    />
                  </span>
                  <span className="w-16 shrink-0 text-right font-bold">{w.xp} XP</span>
                </li>
              ))}
            </ol>
          </div>
        </Card>
      </section>

      <section aria-labelledby="accuracy" className="flex flex-col gap-3">
        <h2 id="accuracy" className="text-xl font-extrabold">
          Writing from memory, last 30 days
        </h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <Card className="p-4">
            <p className="text-2xl font-black">{percent(all.correct, all.attempts)}</p>
            <CardDescription>
              {all.correct} of {all.attempts} written correctly
            </CardDescription>
          </Card>
          <Card className="p-4">
            <p className="text-2xl font-black">{percent(reviews.correct, reviews.attempts)}</p>
            <CardDescription>
              in review rounds ({reviews.correct} of {reviews.attempts})
            </CardDescription>
          </Card>
          <Card className="p-4">
            <p className="text-2xl font-black">
              {stats.lessons.completed + stats.lessons.testedOut}/{stats.lessons.total}
            </p>
            <CardDescription>
              lessons done
              {stats.lessons.testedOut > 0 ? ` (${stats.lessons.testedOut} by placement)` : ""}
            </CardDescription>
          </Card>
        </div>
        <p className="text-muted-foreground text-xs">
          “Correct” means the app rated the character Good or Excellent. Its automatic judgement can
          be wrong. Guided tracing isn&apos;t counted here, and the app doesn&apos;t measure study
          time.
        </p>
      </section>
    </>
  );
}
