import { Badge } from "@/components/ui/badge";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import type { WritingHistory } from "@/features/learning/library";
import { nextReviewText } from "@/features/progress/next-review";

const RESULT_LABEL = {
  EXCELLENT: "Excellent",
  GOOD: "Good",
  NEEDS_IMPROVEMENT: "Needs improvement",
  TRY_AGAIN: "Try again",
  SKIPPED: "Skipped",
} as const;

const LEVEL_LABEL = {
  NEW: "New",
  LEARNING: "Learning",
  FAMILIAR: "Familiar",
  MASTERED: "Mastered",
} as const;

function rate(n: number, of: number) {
  return of > 0 ? `${n} of ${of} (${Math.round((n / of) * 100)} %)` : "not yet measured";
}

/**
 * The learner's own record for a character. Guided practice, recall and technique stay
 * separate (M7); scores are the engine's estimate, not a judgement of perfect handwriting.
 */
export function WritingHistorySection({
  history,
  timezone,
  now,
}: {
  history: WritingHistory;
  timezone: string;
  now: Date;
}) {
  const { mastery } = history;
  const date = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: safeZone(timezone),
  });
  return (
    <section aria-labelledby="your-writing" className="flex flex-col gap-3">
      <h2 id="your-writing" className="text-xl font-extrabold">
        Your writing
      </h2>
      {!mastery ? (
        <Card>
          <CardTitle className="text-base">Not practised yet</CardTitle>
          <CardDescription>
            Write it once in a lesson or with “Practise writing” and your history appears here.
          </CardDescription>
        </Card>
      ) : (
        <Card className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={mastery.level === "MASTERED" ? "default" : "muted"}>
              {LEVEL_LABEL[mastery.level]}
            </Badge>
            {history.needsWork ? <Badge variant="danger">Needs work</Badge> : null}
          </div>
          <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
            <dt className="font-bold">From memory</dt>
            <dd>{rate(mastery.recall.successes, mastery.recall.attempts)}</dd>
            <dt className="font-bold">Stroke order and direction</dt>
            <dd>{rate(mastery.technique.clean, mastery.technique.judged)}</dd>
            <dt className="font-bold">Guided tracing</dt>
            <dd>
              {mastery.guidedAttempts} time{mastery.guidedAttempts === 1 ? "" : "s"} (not counted as
              recall)
            </dd>
            <dt className="font-bold">Next review</dt>
            <dd>
              {history.nextReviewAt
                ? nextReviewText(history.nextReviewAt, now, timezone)
                : "not scheduled yet"}
            </dd>
          </dl>
          {history.needsWork ? (
            <p className="text-sm">
              Tip: watch the stroke order once more, then write it from memory without hints.
            </p>
          ) : null}
        </Card>
      )}
      {history.recent.length > 0 ? (
        <div>
          <h3 className="mb-2 font-extrabold">Latest attempts</h3>
          <ol className="flex flex-col gap-1 text-sm" aria-label="Latest attempts, newest first">
            {history.recent.map((r, i) => (
              <li
                key={i}
                className="border-border flex flex-wrap items-center gap-x-3 gap-y-1 border-b py-1.5 last:border-b-0"
              >
                <time dateTime={r.occurredAt.toISOString()} className="text-muted-foreground">
                  {date.format(r.occurredAt)}
                </time>
                <span>{r.mode === "GUIDED" ? "Guided" : "From memory"}</span>
                <span className="font-bold">{RESULT_LABEL[r.result]}</span>
                {r.score !== null ? (
                  <span className="text-muted-foreground">score {Math.round(r.score)}</span>
                ) : null}
                {r.techniqueOk === false ? <Badge variant="warning">Stroke order</Badge> : null}
              </li>
            ))}
          </ol>
          <p className="text-muted-foreground mt-2 text-xs">
            Scores are the app&apos;s automatic estimate and can be wrong. Practice of lessons you
            haven&apos;t reached isn&apos;t recorded here.
          </p>
        </div>
      ) : null}
    </section>
  );
}

function safeZone(zone: string) {
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: zone });
    return zone;
  } catch {
    return "UTC";
  }
}
