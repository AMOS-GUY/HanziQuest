"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { submitCheckAction } from "@/features/assessment/practice-check-actions";
import type { PublicQuestion } from "@/features/assessment/practice-check-rules";
import { cn } from "@/lib/utilities/cn";

/**
 * Answers one practice check (V3 D). The browser only has prompts and option texts; the server
 * scores the submission. The countdown is a display: the server decides whether it was late.
 */
export function CheckForm({
  checkId,
  questions,
  secondsLeft,
}: {
  checkId: string;
  questions: PublicQuestion[];
  secondsLeft: number | null;
}) {
  const router = useRouter();
  const [answers, setAnswers] = useState<(number | null)[]>(() => questions.map(() => null));
  const [left, setLeft] = useState(secondsLeft);
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (left === null || left <= 0) return;
    const t = setTimeout(() => setLeft((s) => (s === null ? s : s - 1)), 1000);
    return () => clearTimeout(t);
  }, [left]);

  const unanswered = answers.filter((a) => a === null).length;

  function submit() {
    setError(undefined);
    startTransition(async () => {
      const r = await submitCheckAction({ checkId, answers });
      if (r.error) setError(r.error);
      else router.refresh();
    });
  }

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {left !== null ? (
        <p className="text-sm font-bold" aria-live="off">
          {left > 0
            ? `Time left: ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`
            : "Time is up. You can still submit; the result will be marked over time."}
        </p>
      ) : null}
      <ol className="flex flex-col gap-4">
        {questions.map((q, i) => (
          <li key={i}>
            <fieldset className="border-border flex flex-col gap-2 rounded-[var(--radius-card)] border-2 p-4">
              <legend className="px-1 font-bold">
                {i + 1}.{" "}
                {q.kind === "meaning"
                  ? "What does this character mean?"
                  : q.kind === "pinyin"
                    ? "How is this character read?"
                    : q.kind === "tone"
                      ? "Which tone does this character have?"
                      : "Which character means this?"}
              </legend>
              <p
                lang={q.promptIsHanzi ? "zh" : undefined}
                className={cn(q.promptIsHanzi ? "hanzi text-5xl" : "text-xl font-bold")}
              >
                {q.prompt}
              </p>
              <div className="grid grid-cols-2 gap-2">
                {q.options.map((o, j) => {
                  const id = `q${i}-o${j}`;
                  return (
                    <label
                      key={id}
                      htmlFor={id}
                      className={cn(
                        "border-border has-[:focus-visible]:outline-primary flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border-2 px-3 py-2 has-[:focus-visible]:outline-2",
                        answers[i] === j && "border-primary bg-accent",
                      )}
                    >
                      <input
                        id={id}
                        type="radio"
                        name={`q${i}`}
                        className="accent-primary size-4"
                        checked={answers[i] === j}
                        onChange={() => setAnswers((a) => a.map((v, k) => (k === i ? j : v)))}
                      />
                      <span
                        lang={o.isHanzi ? "zh" : undefined}
                        className={cn(o.isHanzi ? "hanzi text-3xl" : "font-semibold")}
                      >
                        {o.text}
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          </li>
        ))}
      </ol>
      {error ? <Alert variant="error">{error}</Alert> : null}
      <Button type="submit" size="lg" disabled={pending} className="self-start">
        {pending
          ? "Checking…"
          : unanswered > 0
            ? `Submit (${unanswered} unanswered)`
            : "Submit answers"}
      </Button>
    </form>
  );
}
