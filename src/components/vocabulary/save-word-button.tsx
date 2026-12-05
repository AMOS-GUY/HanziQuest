"use client";

import { useState, useTransition } from "react";
import { Bookmark, BookmarkCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { setWordSavedAction } from "@/features/learning/saved-word-actions";

/** Toggles a word on the learner's saved list. The server decides; the button follows it. */
export function SaveWordButton({
  vocabularyId,
  initiallySaved,
}: {
  vocabularyId: string;
  initiallySaved: boolean;
}) {
  const [saved, setSaved] = useState(initiallySaved);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function toggle() {
    setError(null);
    startTransition(async () => {
      try {
        const result = await setWordSavedAction({ vocabularyId, saved: !saved });
        if (result.error) setError(result.error);
        else if (typeof result.saved === "boolean") setSaved(result.saved);
      } catch {
        setError("Couldn't reach HanziQuest. Check your connection and try again.");
      }
    });
  }

  return (
    <div className="flex flex-col items-center gap-1">
      <Button type="button" variant="secondary" size="sm" disabled={pending} onClick={toggle}>
        {saved ? <BookmarkCheck aria-hidden /> : <Bookmark aria-hidden />}
        {saved ? "Remove from saved" : "Save word"}
      </Button>
      <p className="sr-only" aria-live="polite">
        {saved ? "Saved to your words." : ""}
      </p>
      {error ? (
        <p role="alert" className="text-danger text-sm">
          {error}
        </p>
      ) : null}
    </div>
  );
}
