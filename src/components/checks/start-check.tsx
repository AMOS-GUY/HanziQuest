"use client";

import { useState, useTransition } from "react";
import { Timer } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { unstable_rethrow } from "next/navigation";
import { startCheckAction } from "@/features/assessment/practice-check-actions";
import { TIMED_LIMIT_SECONDS } from "@/features/assessment/practice-check-rules";

export function StartCheck() {
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const start = (timed: boolean) =>
    startTransition(async () => {
      setError(undefined);
      let r: { error?: string } | undefined;
      try {
        r = await startCheckAction({ timed });
      } catch (e) {
        // The redirect to the new check is navigation, not a failure.
        unstable_rethrow(e);
        setError("Couldn't reach HanziQuest. Check your connection and try again.");
        return;
      }
      if (r?.error) setError(r.error);
    });
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <Button size="lg" disabled={pending} onClick={() => start(false)}>
          Start a check
        </Button>
        <Button size="lg" variant="secondary" disabled={pending} onClick={() => start(true)}>
          <Timer aria-hidden /> Timed ({TIMED_LIMIT_SECONDS / 60} minutes)
        </Button>
      </div>
      {error ? <Alert variant="error">{error}</Alert> : null}
    </div>
  );
}
