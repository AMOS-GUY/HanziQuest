"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Eraser, Lightbulb, Loader2, RotateCcw, SkipForward, Undo2, X } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ProgressBar } from "@/components/ui/progress-bar";
import { HandwritingCanvas } from "@/components/handwriting/handwriting-canvas";
import { GuidedPractice } from "@/components/handwriting/guided-practice";
import { BAND_COPY, BandBanner, WritingFeedback } from "@/components/feedback/writing-feedback";
import { DisputeResult } from "@/components/feedback/dispute-result";
import { evaluateWord } from "@/features/handwriting/evaluate";
import { fromMakeMeAHanzi } from "@/features/handwriting/reference";
import type { EvaluationBand, InkStroke, WordEvaluation } from "@/features/handwriting/types";
import type { ExerciseDTO, PracticePayload } from "@/features/exercises/dto";
import {
  ApiRequestError,
  isNetworkFailure,
  learningApi,
  withRetry,
  type ProgressDelta,
} from "@/features/exercises/client-api";
import { enqueue, queueSent, settleSent, writeAhead } from "@/features/offline/client/sync";
import { getDb } from "@/features/offline/client/db";
import { clearDraft, loadDraft, saveDraft } from "@/features/offline/client/drafts";
import { hasInk } from "@/features/offline/drafts";
import { DONE_CLEANUP_WAIT_MS, mergeAttemptIds, settleWithin } from "@/features/offline/resume";
import { cn } from "@/lib/utilities/cn";
import { PREVIEW_PRACTICE_NOTICE, saveStatusText, type SaveState } from "./save-status";

export type PracticeMode =
  /** `resumeSessionId`: the session of an online run saved on this device (D-110). */
  | { kind: "lesson"; lessonId: string; resumeSessionId?: string }
  /** `sessionId`: a review round downloaded for offline use, started online (D-104). */
  | { kind: "review"; sessionId?: string }
  | { kind: "free" }
  /** Admin preview: graded locally, nothing is saved. */
  | { kind: "preview" };
/**
 * The page heading for screen readers (the practice screen has no visible title). Admin preview
 * is embedded in a page that already has its own <h1> (the lesson title), so it adds none.
 */
const PRACTICE_HEADING: Record<PracticeMode["kind"], string | null> = {
  lesson: "Lesson practice",
  review: "Review",
  free: "Character practice",
  preview: null,
};

type Outcome =
  | { kind: "writing"; band: EvaluationBand; evaluation: WordEvaluation; eventId: string }
  | { kind: "guided"; band: EvaluationBand; mistakes: number; eventId: string };

const PROMPT_LABEL: Record<ExerciseDTO["type"], string> = {
  PINYIN_TO_HANZI: "Write it in characters",
  MEANING_TO_HANZI: "Write the Chinese for",
  GUIDED_STROKE: "Trace each stroke in order",
  FREEHAND_WRITING: "Write from memory",
  CHARACTER_RECONSTRUCTION: "Rebuild the character",
  LISTENING_TO_WRITING: "Write what you hear",
};

function guidedBand(mistakes: number, strokeCount: number): EvaluationBand {
  if (mistakes === 0) return "EXCELLENT";
  if (mistakes <= Math.max(1, Math.floor(strokeCount / 3))) return "GOOD";
  if (mistakes <= strokeCount) return "NEEDS_IMPROVEMENT";
  return "TRY_AGAIN";
}

function Prompt({ exercise, ref }: { exercise: ExerciseDTO; ref?: React.Ref<HTMLDivElement> }) {
  const p = exercise.prompt;
  return (
    // Focus target when a new exercise starts (keyboard and screen-reader users).
    <div ref={ref} tabIndex={-1} className="text-center focus:outline-none">
      <p className="text-primary text-sm font-extrabold tracking-wide uppercase">
        {PROMPT_LABEL[exercise.type]}
      </p>
      {/* A second field appears only when another word shares the first one (D-105). */}
      {exercise.type === "PINYIN_TO_HANZI" ? (
        <p className="mt-1 text-3xl font-black">
          {p.pinyin}
          {p.meaning ? (
            <span className="text-muted-foreground text-2xl font-semibold"> · {p.meaning}</span>
          ) : null}
        </p>
      ) : null}
      {exercise.type === "MEANING_TO_HANZI" ? (
        <p className="mt-1 text-3xl font-black">
          “{p.meaning}”
          {p.pinyin ? (
            <span className="text-muted-foreground text-2xl font-semibold"> · {p.pinyin}</span>
          ) : null}
        </p>
      ) : null}
      {exercise.type === "FREEHAND_WRITING" ? (
        <p className="mt-1 text-2xl font-black">
          {p.pinyin} <span className="text-muted-foreground font-semibold">· {p.meaning}</span>
        </p>
      ) : null}
      {exercise.type === "GUIDED_STROKE" ? (
        <p className="mt-1 text-2xl font-black">
          <span lang="zh" className="hanzi">
            {p.hanzi}
          </span>{" "}
          {p.pinyin} <span className="text-muted-foreground font-semibold">· {p.meaning}</span>
        </p>
      ) : null}
    </div>
  );
}

export function PracticeRunner({
  payload,
  mode = { kind: "free" },
  userId,
  exitHref,
  onDone,
  resume,
  onProgress,
  persist,
}: {
  payload: PracticePayload;
  mode?: PracticeMode;
  /** Owner of anything queued offline. */
  userId: string;
  exitHref: string;
  /**
   * Called once when the round is finished (`queued`: something waits to sync). A returned
   * promise is the device's clean-up (the finished run, a used-up review round): the summary and
   * its links appear only after it settles, so leaving at once can't keep a finished round.
   */
  onDone?: (result: { queued: boolean }) => void | Promise<unknown>;
  /** Saved progress of an offline run to continue (D-108). */
  resume?: { results: Record<string, string>; attemptIds: string[]; index: number };
  /** Called after each answer with what to save for continuing later (D-108, D-110). */
  onProgress?: (progress: {
    results: Record<string, string>;
    attemptIds: string[];
    sessionId?: string;
  }) => void;
  /**
   * Keeps the unfinished drawing on this device (D-110), per account and practice context, so a
   * reload or browser restart restores it. Never graded or synced from there.
   */
  persist?: { context: string; contentVersion?: number };
}) {
  const { exercises, strokeData, candidates } = payload;
  const lessonId = mode.kind === "lesson" ? mode.lessonId : undefined;
  const reduceMotion = useReducedMotion();
  // A downloaded review round brings its own session, started online (D-104).
  const [sessionId, setSessionId] = useState<string | null>(
    mode.kind === "review" ? (mode.sessionId ?? null) : null,
  );
  const [sessionError, setSessionError] = useState<string>();
  /** Set when a saved online run couldn't continue its session and started over (D-110). */
  const [restarted, setRestarted] = useState(false);
  const [index, setIndex] = useState(() =>
    resume && resume.index < exercises.length ? resume.index : 0,
  );
  const resumedAt = useRef(resume && resume.index < exercises.length ? resume.index : null);
  const [phase, setPhase] = useState<"answer" | "feedback" | "done">("answer");
  const [drawings, setDrawings] = useState<InkStroke[][]>(
    () => exercises[resumedAt.current ?? 0]?.characters.map(() => []) ?? [],
  );
  const [active, setActive] = useState(0);
  const promptRef = useRef<HTMLDivElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const firstRender = useRef(true);

  // Move focus with the flow: to the result after Check, to the prompt for a new exercise.
  // The target mounts after the exit animation, so wait for it (up to about a second).
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    const target = phase === "feedback" ? resultRef : phase === "answer" ? promptRef : null;
    if (!target) return;
    let frames = 0;
    let handle = 0;
    const tryFocus = () => {
      if (target.current) target.current.focus({ preventScroll: false });
      else if (frames++ < 60) handle = requestAnimationFrame(tryFocus);
    };
    handle = requestAnimationFrame(tryFocus);
    return () => cancelAnimationFrame(handle);
  }, [phase, index]);
  const [hintLevel, setHintLevel] = useState(0);
  const [outcome, setOutcome] = useState<Outcome>();
  const [saves, setSaves] = useState<Record<string, SaveState>>({});
  const [results, setResults] = useState<Record<string, EvaluationBand | "SKIPPED">>(
    () =>
      (resumedAt.current !== null ? resume!.results : {}) as Record<
        string,
        EvaluationBand | "SKIPPED"
      >,
  );
  const [completion, setCompletion] = useState<{
    nextLessonId: string | null;
    queued: boolean;
  }>();
  const [xpByEvent, setXpByEvent] = useState<Record<string, number>>({});
  /** Attempts the server stored as preview practice (not reached yet, D-085). */
  const [previewEvents, setPreviewEvents] = useState<Record<string, true>>({});
  const [celebrations, setCelebrations] = useState<string[]>([]);
  const [finishing, setFinishing] = useState(false);
  const [finishError, setFinishError] = useState<string>();
  const [quizKey, setQuizKey] = useState(0);
  const startedAt = useRef(Date.now());
  const payloads = useRef(new Map<string, Record<string, unknown>>());
  const savedExercises = useRef(new Set<string>());
  /** Attempts queued before a reload (offline runs); they still belong to this lesson. */
  const earlierAttempts = useRef(resumedAt.current !== null ? resume!.attemptIds : []);

  // Offline runs save their place after each answer, so a reload continues here (D-108).
  const answered = Object.keys(results).length;
  useEffect(() => {
    if (!onProgress || answered === 0) return;
    onProgress({
      results,
      attemptIds: mergeAttemptIds(earlierAttempts.current, [...payloads.current.keys()]),
      ...(sessionId ? { sessionId } : {}),
    });
  }, [results, answered, onProgress, sessionId]);

  const exercise = exercises[index];

  const sessionKind = mode.kind;
  const presetSession = mode.kind === "review" ? mode.sessionId : undefined;
  const resumeSessionId = mode.kind === "lesson" ? mode.resumeSessionId : undefined;
  useEffect(() => {
    if (sessionKind === "free" || sessionKind === "preview") return;
    if (presetSession) return;
    let cancelled = false;
    (lessonId ? learningApi.startSession(lessonId, resumeSessionId) : learningApi.startReview())
      .then((r: { sessionId: string; resumed?: boolean }) => {
        if (cancelled) return;
        setSessionId(r.sessionId);
        // The saved session ended elsewhere (finished in another tab, for example): completion
        // needs every exercise in one session, so the lesson starts over (D-110).
        if (resumeSessionId && !r.resumed && resumedAt.current !== null) {
          resumedAt.current = null;
          earlierAttempts.current = [];
          setResults({});
          setIndex(0);
          resetFor(0);
          setRestarted(true);
        }
      })
      .catch((e: unknown) => {
        // Offline: practise without a new session; the attempts and completion are queued. A
        // saved session still exists on the server, so its attempts keep naming it.
        if (cancelled) return;
        if (isNetworkFailure(e)) {
          if (resumeSessionId) setSessionId(resumeSessionId);
          return;
        }
        setSessionError(e instanceof ApiRequestError ? e.message : "Could not start practice.");
      });
    return () => {
      cancelled = true;
    };
    // resetFor only touches state setters and refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lessonId, sessionKind, presetSession, resumeSessionId]);

  const doneReported = useRef(false);
  const [doneSettled, setDoneSettled] = useState(false);
  useEffect(() => {
    if (phase !== "done" || !completion || doneReported.current) return;
    doneReported.current = true;
    void settleWithin(onDone?.({ queued: completion.queued }), DONE_CLEANUP_WAIT_MS).then(() =>
      setDoneSettled(true),
    );
  }, [phase, completion, onDone]);

  const celebrate = useCallback((progress: ProgressDelta | null | undefined) => {
    if (!progress) return;
    const notes = [
      ...(progress.dailyGoalReached ? ["Daily goal reached!"] : []),
      ...progress.achievements.map((a) => `Achievement unlocked: ${a.name}`),
    ];
    if (notes.length) setCelebrations((c) => [...c, ...notes]);
  }, []);

  const references = useMemo(() => {
    const byHanzi = new Map(candidates.map((c) => [c.hanzi, c]));
    return (hanzi: string) =>
      byHanzi.get(hanzi) ?? fromMakeMeAHanzi(hanzi, strokeData[hanzi]?.medians ?? []);
  }, [candidates, strokeData]);

  // Unfinished drawing (D-110): restored once on arrival, then saved after every change.
  const draftContext = persist?.context;
  const draftVersion = persist?.contentVersion;
  const [draftReady, setDraftReady] = useState(!draftContext);
  const [restoredDraft, setRestoredDraft] = useState<string | null>(null);
  const [storageUnavailable, setStorageUnavailable] = useState(false);
  const draftChain = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {
    if (!draftContext) return;
    let cancelled = false;
    const first = exercises[resumedAt.current ?? 0];
    void Promise.resolve()
      .then(() => {
        // No IndexedDB (some private modes): practice works, unfinished writing isn't kept.
        if (!getDb()) throw new Error("storage unavailable");
        return loadDraft(userId, draftContext, first, draftVersion);
      })
      .then((draft) => {
        if (cancelled || !draft) return;
        setDrawings(draft.drawings);
        setActive(draft.active);
        setHintLevel(draft.hintLevel);
        startedAt.current = Date.now() - draft.elapsedMs;
        setRestoredDraft(draft.exerciseId);
      })
      .catch(() => !cancelled && setStorageUnavailable(true))
      .finally(() => !cancelled && setDraftReady(true));
    return () => {
      cancelled = true;
    };
    // Only on arrival: later exercises start empty.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftContext, userId]);

  const draftExercise = phase === "answer" && exercise?.type !== "GUIDED_STROKE" ? exercise : null;
  useEffect(() => {
    if (!draftContext || !draftReady || !draftExercise) return;
    const state = hasInk(drawings)
      ? {
          exerciseId: draftExercise.id,
          characters: draftExercise.characters,
          drawings,
          active,
          hintLevel,
          elapsedMs: Math.min(3_600_000, Date.now() - startedAt.current),
          ...(draftVersion !== undefined ? { contentVersion: draftVersion } : {}),
        }
      : null;
    draftChain.current = draftChain.current
      .then(async () => {
        if (!state) return clearDraft(userId, draftContext);
        if (!(await saveDraft(userId, draftContext, state))) setStorageUnavailable(true);
      })
      .catch(() => setStorageUnavailable(true));
  }, [draftContext, draftReady, draftExercise, drawings, active, hintLevel, userId, draftVersion]);

  /** The drawing became an answer (or was skipped): the draft is no longer unfinished work. */
  const dropDraft = () => {
    if (!draftContext) return;
    draftChain.current = draftChain.current
      .then(() => clearDraft(userId, draftContext))
      .catch(() => undefined);
  };

  const resetFor = (i: number) => {
    setDrawings(exercises[i]?.characters.map(() => []) ?? []);
    setActive(0);
    setHintLevel(0);
    setOutcome(undefined);
    setQuizKey((k) => k + 1);
    startedAt.current = Date.now();
    setPhase("answer");
  };

  const save = useCallback(
    async (eventId: string, exerciseId: string) => {
      const body = payloads.current.get(eventId);
      if (!body) return;
      setSaves((s) => ({ ...s, [eventId]: "saving" }));
      // Write-ahead (D-110): the attempt is on this device before the request, so closing the
      // tab mid-request can't lose it. The same event id is used for both: the server stores it
      // once (`clientEventId`), however many times it arrives.
      const protectedCopy = await writeAhead(userId, {
        id: eventId,
        type: "attempt",
        payload: body,
      }).catch(() => false);
      try {
        const response = await withRetry(() => learningApi.submitAttempt(body), 2);
        if (protectedCopy) await settleSent(eventId).catch(() => undefined);
        setSaves((s) => ({ ...s, [eventId]: "saved" }));
        setXpByEvent((x) => ({ ...x, [eventId]: response.xpAwarded }));
        if (response.counted === false) setPreviewEvents((p) => ({ ...p, [eventId]: true }));
        celebrate(response.progress);
        savedExercises.current.add(exerciseId);
        // The server re-evaluates handwriting; its result is authoritative.
        const ev = response.evaluation as WordEvaluation | undefined;
        if (ev && Array.isArray(ev.characters)) {
          setOutcome((o) =>
            o && o.eventId === eventId && o.kind === "writing"
              ? { ...o, band: ev.band, evaluation: ev }
              : o,
          );
          setResults((r) => ({ ...r, [exerciseId]: ev.band }));
        }
      } catch (error) {
        // Offline, server trouble or an expired sign-in: keep it for upload. Other refusals
        // (invalid, locked) would be refused again, so the copy goes.
        const keep =
          isNetworkFailure(error) || (error instanceof ApiRequestError && error.status === 401);
        let queued = false;
        if (keep) {
          queued = protectedCopy
            ? await queueSent(eventId).catch(() => false)
            : await enqueue(userId, { id: eventId, type: "attempt", payload: body }).catch(
                () => false,
              );
        } else if (protectedCopy) {
          await settleSent(eventId).catch(() => undefined);
        }
        setSaves((s) => ({ ...s, [eventId]: queued ? "queued" : "failed" }));
        if (queued) savedExercises.current.add(exerciseId);
      }
    },
    [celebrate, userId],
  );

  const submit = (body: Record<string, unknown>) => {
    if (!exercise) return "";
    const eventId = crypto.randomUUID();
    if (mode.kind === "preview") return eventId;
    dropDraft();
    payloads.current.set(eventId, {
      clientEventId: eventId,
      exerciseId: exercise.id,
      ...(sessionId ? { sessionId } : {}),
      occurredAt: new Date().toISOString(),
      durationMs: Math.min(3_600_000, Date.now() - startedAt.current),
      hintsUsed: hintLevel,
      ...body,
    });
    void save(eventId, exercise.id);
    return eventId;
  };

  const check = () => {
    if (!exercise) return;
    const refs = exercise.characters.map(references);
    const evaluation = evaluateWord(drawings, refs, { candidates });
    const eventId = submit({ kind: "writing", drawings });
    setOutcome({ kind: "writing", band: evaluation.band, evaluation, eventId });
    setResults((r) => ({ ...r, [exercise.id]: evaluation.band }));
    setPhase("feedback");
  };

  const guidedDone = ({ mistakes }: { mistakes: number }) => {
    if (!exercise) return;
    const strokes = strokeData[exercise.characters[0]!]?.strokes.length ?? 1;
    const band = guidedBand(mistakes, strokes);
    const eventId = submit({ kind: "guided", mistakes });
    setOutcome({ kind: "guided", band, mistakes, eventId });
    setResults((r) => ({ ...r, [exercise.id]: band }));
    setPhase("feedback");
  };

  const skip = () => {
    if (!exercise) return;
    submit({ kind: "skip" });
    const latest = { ...results, [exercise.id]: "SKIPPED" as const };
    setResults(latest);
    next(latest);
  };

  const finish = async () => {
    setFinishing(true);
    setFinishError(undefined);
    const queueCompletion = async () => {
      if (!lessonId) return false;
      return enqueue(userId, {
        id: crypto.randomUUID(),
        type: "lesson.complete",
        payload: {
          lessonId,
          sessionId,
          attemptIds: mergeAttemptIds(earlierAttempts.current, [...payloads.current.keys()]),
        },
      });
    };
    const anyQueued = Object.values(saves).some((v) => v === "queued");
    if (mode.kind === "preview") {
      setCompletion({ nextLessonId: null, queued: false });
      setPhase("done");
      setFinishing(false);
      return;
    }
    try {
      if (sessionId && !anyQueued) {
        try {
          const r = await withRetry(() => learningApi.completeSession(sessionId), 2);
          celebrate(r.progress);
          setCompletion({ nextLessonId: r.nextLessonId, queued: false });
        } catch (e) {
          if (!isNetworkFailure(e) || !(await queueCompletion())) throw e;
          setCompletion({ nextLessonId: null, queued: true });
        }
      } else if (lessonId) {
        if (!(await queueCompletion())) throw new Error("offline storage unavailable");
        setCompletion({ nextLessonId: null, queued: true });
      } else {
        setCompletion({ nextLessonId: null, queued: anyQueued });
      }
      setPhase("done");
    } catch (e) {
      setFinishError(
        e instanceof ApiRequestError
          ? e.message
          : "Could not save your progress. Check your connection and try again.",
      );
    } finally {
      setFinishing(false);
    }
  };

  /** Moves to the next exercise not yet done (or skipped); finishes when none is left. */
  function next(latest: Record<string, EvaluationBand | "SKIPPED"> = results) {
    const pendingIndex = exercises.findIndex(
      (e, i) => i > index && (!latest[e.id] || latest[e.id] === "SKIPPED"),
    );
    if (pendingIndex >= 0) {
      setIndex(pendingIndex);
      resetFor(pendingIndex);
    } else {
      void finish();
    }
  }

  const failedSaves = Object.entries(saves).filter(([, s]) => s === "failed");
  const retryFailed = () => {
    for (const [eventId] of failedSaves) {
      const body = payloads.current.get(eventId);
      if (body) void save(eventId, String(body.exerciseId));
    }
  };

  if (sessionError) {
    return (
      <div className="mx-auto flex max-w-md flex-col gap-4 py-10">
        <Alert variant="error">{sessionError}</Alert>
        <Button asChild>
          <Link href={exitHref}>Back</Link>
        </Button>
      </div>
    );
  }

  if (exercises.length === 0) {
    return (
      <div className="py-16 text-center">
        <p className="text-muted-foreground">This lesson has no exercises yet.</p>
        <Button asChild className="mt-4">
          <Link href={exitHref}>Back</Link>
        </Button>
      </div>
    );
  }

  if (phase === "done" && !doneSettled) {
    return (
      <p role="status" className="text-muted-foreground py-10 text-center font-semibold">
        Saving your round on this device…
      </p>
    );
  }
  if (phase === "done") {
    const values = Object.values(results);
    const count = (b: string) => values.filter((v) => v === b).length;
    const xpEarned = Object.values(xpByEvent).reduce((t, v) => t + v, 0);
    // Characters missed this round (V3 A session summary), once each, in round order.
    const missed = [
      ...new Set(
        exercises
          .filter((e) => results[e.id] === "NEEDS_IMPROVEMENT" || results[e.id] === "TRY_AGAIN")
          .flatMap((e) => e.characters),
      ),
    ];
    return (
      <div className="mx-auto flex max-w-md flex-col gap-5 py-10 text-center">
        <h1 className="text-3xl font-black">
          {lessonId
            ? "Lesson complete!"
            : mode.kind === "review"
              ? "Review done!"
              : "Practice complete!"}
        </h1>
        {xpEarned > 0 ? <p className="text-primary text-xl font-black">+{xpEarned} XP</p> : null}
        {Object.keys(previewEvents).length > 0 ? (
          <p className="text-muted-foreground text-sm font-semibold">{PREVIEW_PRACTICE_NOTICE}</p>
        ) : null}
        {celebrations.length ? (
          <ul className="flex flex-col gap-1" aria-label="Rewards">
            {celebrations.map((c) => (
              <li
                key={c}
                className="bg-accent text-accent-foreground rounded-xl px-3 py-2 font-bold"
              >
                {c}
              </li>
            ))}
          </ul>
        ) : null}
        {completion?.queued ? (
          <Alert>
            Your practice is saved on this device and will sync when you&apos;re back online.
            {lessonId ? " The lesson is marked complete once it syncs." : ""}
          </Alert>
        ) : null}
        <Card className="grid grid-cols-2 gap-3 text-left">
          {(["EXCELLENT", "GOOD", "NEEDS_IMPROVEMENT", "TRY_AGAIN", "SKIPPED"] as const).map(
            (b) => (
              <div key={b}>
                <p className="text-2xl font-black">{count(b)}</p>
                <p className="text-muted-foreground text-sm">
                  {BAND_COPY[b].title.replace("!", "")}
                </p>
              </div>
            ),
          )}
        </Card>
        {missed.length > 0 ? (
          <div className="flex flex-col gap-2 text-left">
            <p className="font-bold">Worth another look</p>
            <ul className="flex flex-wrap gap-2" aria-label="Characters missed this round">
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
            <p className="text-muted-foreground text-sm">
              {mode.kind === "review"
                ? "Characters you miss come back for review soon."
                : "Open one to see its strokes and your history."}
            </p>
          </div>
        ) : null}
        {completion?.nextLessonId ? (
          <Button asChild size="lg">
            <Link href={`/learn/${completion.nextLessonId}`}>Next lesson</Link>
          </Button>
        ) : null}
        <Button asChild size="lg" variant={completion?.nextLessonId ? "secondary" : "primary"}>
          <Link href={lessonId && !completion?.queued ? "/learn" : exitHref}>
            {lessonId && !completion?.queued ? "Back to learning path" : "Done"}
          </Link>
        </Button>
      </div>
    );
  }

  if (!exercise || !draftReady) return null;
  const firstSkipped = exercises.findIndex((e) => results[e.id] === "SKIPPED");
  const isWriting = exercise.type !== "GUIDED_STROKE";
  const allDrawn = drawings.every((d) => d.length > 0);
  const currentSave = outcome ? saves[outcome.eventId] : undefined;
  const activeHanzi = exercise.characters[active]!;
  const textHint =
    exercise.type === "MEANING_TO_HANZI" || exercise.type === "PINYIN_TO_HANZI"
      ? exercise.hint
      : null;

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-4 py-2">
      {PRACTICE_HEADING[mode.kind] ? (
        <h1 className="sr-only">{PRACTICE_HEADING[mode.kind]}</h1>
      ) : null}
      <div className="flex items-center gap-3">
        <Button asChild variant="ghost" size="icon" aria-label="Exit practice">
          <Link href={exitHref}>
            <X className="size-5" />
          </Link>
        </Button>
        <ProgressBar
          value={index + (phase === "feedback" ? 1 : 0)}
          max={exercises.length}
          label="Exercise progress"
        />
        <span className="text-muted-foreground text-sm font-bold whitespace-nowrap">
          {index + 1}/{exercises.length}
        </span>
      </div>
      {resumedAt.current !== null && resumedAt.current === index && phase === "answer" ? (
        <p role="status" className="text-muted-foreground text-sm font-bold">
          {mode.kind === "lesson" && mode.resumeSessionId
            ? "Continuing where you stopped."
            : "Continuing where you stopped. Earlier answers are saved on this device."}
        </p>
      ) : null}
      {restoredDraft === exercise.id && phase === "answer" ? (
        <p role="status" className="text-muted-foreground text-sm font-bold">
          Your unfinished writing was restored. It isn&apos;t checked until you tap Check.
        </p>
      ) : null}
      {restarted && index === 0 && phase === "answer" ? (
        <p role="status" className="text-muted-foreground text-sm font-bold">
          Your earlier practice of this lesson had already ended, so it starts again here.
        </p>
      ) : null}
      {storageUnavailable && isWriting && phase === "answer" ? (
        <Alert>
          This browser isn&apos;t saving unfinished writing (storage is blocked or full). Finish
          this exercise before closing the page.
        </Alert>
      ) : null}

      {finishError ? (
        <Alert variant="error" className="flex flex-col gap-2">
          <span>{finishError}</span>
          {firstSkipped >= 0 ? (
            <Button
              size="sm"
              variant="secondary"
              className="self-start"
              onClick={() => {
                setFinishError(undefined);
                setIndex(firstSkipped);
                resetFor(firstSkipped);
              }}
            >
              Go to skipped exercises
            </Button>
          ) : null}
        </Alert>
      ) : null}

      <Prompt exercise={exercise} ref={promptRef} />

      <AnimatePresence mode="wait" initial={false}>
        {phase === "answer" ? (
          <motion.div
            key={`answer-${index}-${quizKey}`}
            initial={reduceMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="flex flex-col gap-3"
          >
            {isWriting ? (
              <>
                {exercise.characters.length > 1 ? (
                  <div
                    className="flex justify-center gap-2"
                    role="group"
                    aria-label="Character to write"
                  >
                    {exercise.characters.map((_, i) => (
                      <button
                        key={i}
                        type="button"
                        aria-pressed={i === active}
                        onClick={() => setActive(i)}
                        className={cn(
                          "border-border rounded-full border-2 px-4 py-1 text-sm font-bold",
                          i === active && "border-primary bg-accent text-accent-foreground",
                          drawings[i]!.length > 0 && i !== active && "border-primary/50",
                        )}
                      >
                        Character {i + 1}
                        {drawings[i]!.length > 0 ? " ✓" : ""}
                      </button>
                    ))}
                  </div>
                ) : null}
                <HandwritingCanvas
                  key={`${index}-${active}-${quizKey}`}
                  strokes={drawings[active]!}
                  onChange={(s) => setDrawings((d) => d.map((v, i) => (i === active ? s : v)))}
                  ghost={hintLevel >= (textHint ? 2 : 1) ? activeHanzi : null}
                  label={`Writing area for character ${active + 1} of ${exercise.characters.length}`}
                  // Short screens (landscape phones): keep the controls reachable without
                  // scrolling while writing.
                  className="mx-auto max-w-[max(16rem,calc(100dvh-19rem))]"
                />
                <p className="text-muted-foreground -mt-1 text-center text-xs" aria-live="off">
                  {drawings[active]!.length === 0
                    ? "Write with your finger, stylus or mouse."
                    : `${drawings[active]!.length} stroke${drawings[active]!.length === 1 ? "" : "s"}`}
                </p>
                {textHint && hintLevel >= 1 ? (
                  <p className="text-muted-foreground text-center text-sm font-bold">
                    Hint: {textHint}
                  </p>
                ) : null}
                <div className="grid grid-cols-4 gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={drawings[active]!.length === 0}
                    onClick={() =>
                      setDrawings((d) => d.map((v, i) => (i === active ? v.slice(0, -1) : v)))
                    }
                  >
                    <Undo2 aria-hidden /> Undo
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={drawings[active]!.length === 0}
                    onClick={() => setDrawings((d) => d.map((v, i) => (i === active ? [] : v)))}
                  >
                    <Eraser aria-hidden /> Clear
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={hintLevel >= (textHint ? 2 : 1)}
                    onClick={() => setHintLevel((h) => h + 1)}
                  >
                    <Lightbulb aria-hidden /> Hint
                  </Button>
                  <Button variant="ghost" size="sm" onClick={skip}>
                    <SkipForward aria-hidden /> Skip
                  </Button>
                </div>
                {exercise.characters.length > 1 &&
                active < exercise.characters.length - 1 &&
                !allDrawn ? (
                  <Button
                    size="lg"
                    disabled={drawings[active]!.length === 0}
                    onClick={() => setActive(active + 1)}
                  >
                    Next character
                  </Button>
                ) : (
                  <Button size="lg" disabled={!allDrawn} onClick={check}>
                    Check
                  </Button>
                )}
                <p className="text-muted-foreground text-center text-xs">
                  {hintLevel > 0
                    ? "You used a hint, so this counts as guided practice rather than recall."
                    : "A hint makes this guided practice: it won't count towards remembering."}
                </p>
              </>
            ) : strokeData[activeHanzi] ? (
              <>
                <GuidedPractice
                  key={quizKey}
                  hanzi={activeHanzi}
                  data={strokeData[activeHanzi]!}
                  onComplete={guidedDone}
                />
                <Button variant="ghost" size="sm" onClick={skip} className="self-center">
                  <SkipForward aria-hidden /> Skip
                </Button>
              </>
            ) : (
              <Alert variant="error">Stroke data for this character is missing.</Alert>
            )}
          </motion.div>
        ) : (
          <motion.div
            key={`feedback-${index}-${quizKey}`}
            initial={reduceMotion ? false : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
            className="flex flex-col gap-4"
          >
            <div
              ref={resultRef}
              tabIndex={-1}
              className="flex flex-col gap-4 focus:outline-none"
              aria-label="Result"
              role="group"
            >
              {outcome?.kind === "writing" ? (
                <>
                  <BandBanner band={outcome.band} />
                  <WritingFeedback
                    evaluation={outcome.evaluation}
                    drawings={drawings}
                    strokeData={strokeData}
                  />
                </>
              ) : outcome?.kind === "guided" ? (
                <BandBanner
                  band={outcome.band}
                  detail={
                    outcome.mistakes === 0
                      ? "Every stroke traced in order on the first try."
                      : `Traced with ${outcome.mistakes} mistake${outcome.mistakes === 1 ? "" : "s"}.`
                  }
                />
              ) : null}
            </div>

            <p
              className="text-muted-foreground text-center text-xs font-semibold"
              aria-live="polite"
            >
              {saveStatusText({
                adminPreview: mode.kind === "preview",
                save: currentSave,
                previewAttempt: Boolean(outcome && previewEvents[outcome.eventId]),
                xpAwarded: outcome ? xpByEvent[outcome.eventId] : undefined,
              })}
              {currentSave === "failed" ? (
                <button
                  type="button"
                  className="text-primary ml-1 font-bold underline"
                  onClick={retryFailed}
                >
                  Retry
                </button>
              ) : null}
            </p>

            {outcome?.kind === "writing" && mode.kind !== "preview" ? (
              // M13 (D-081): a structured dispute instead of free-text feedback.
              <DisputeResult
                key={outcome.eventId}
                clientEventId={outcome.eventId}
                result={outcome.band}
                saved={currentSave === "saved"}
              />
            ) : null}
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" size="lg" onClick={() => resetFor(index)}>
                <RotateCcw aria-hidden /> Retry
              </Button>
              <Button
                size="lg"
                disabled={finishing || currentSave === "saving"}
                onClick={() => next()}
              >
                {finishing ? <Loader2 className="animate-spin" aria-hidden /> : null}
                {index + 1 < exercises.length ? "Continue" : "Finish"}
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
