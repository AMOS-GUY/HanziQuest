/**
 * Pure helpers for offline runs (D-108). No browser APIs, so they are unit-tested directly.
 *
 * An offline run is a downloaded lesson or review round in progress. The device remembers which
 * exercises were answered and which attempts were queued, so a reload or a browser restart
 * continues where the learner stopped instead of starting over (which would queue the same
 * review twice). Results here are the device's feedback only; the server grades the queued
 * attempts again when they sync.
 */

export type RunResult = "SKIPPED" | (string & {});

/** Attempt ids a lesson completion may name (the sync schema accepts at most 200). */
export const MAX_RUN_ATTEMPTS = 200;

/**
 * Where to continue a run: the first exercise without a result, else the first skipped one.
 * Null when every exercise has a non-skipped result or nothing was answered (start normally).
 */
export function resumeIndex(
  exerciseIds: readonly string[],
  results: Readonly<Record<string, RunResult>>,
): number | null {
  const known = exerciseIds.filter((id) => results[id] !== undefined);
  if (known.length === 0) return null;
  const open = exerciseIds.findIndex((id) => results[id] === undefined);
  if (open >= 0) return open;
  const skipped = exerciseIds.findIndex((id) => results[id] === "SKIPPED");
  return skipped >= 0 ? skipped : null;
}

/** Only results for exercises still in the payload (content may have changed). */
export function keepKnownResults(
  exerciseIds: readonly string[],
  results: Readonly<Record<string, RunResult>>,
): Record<string, RunResult> {
  const ids = new Set(exerciseIds);
  return Object.fromEntries(Object.entries(results).filter(([id]) => ids.has(id)));
}

/** Earlier attempt ids followed by new ones, without repeats, newest kept when over the cap. */
export function mergeAttemptIds(earlier: readonly string[], added: readonly string[]): string[] {
  return [...new Set([...earlier, ...added])].slice(-MAX_RUN_ATTEMPTS);
}

export type FlushStop = "offline" | "signed-out" | "server";

/** Why an upload stopped, from the HTTP status (null: the request never got an answer). */
export function flushStopReason(status: number | null): FlushStop {
  if (status === null) return "offline";
  if (status === 401 || status === 403) return "signed-out";
  return "server";
}

export type DownloadState = "current" | "outdated" | "unavailable";

/**
 * Compares a downloaded lesson with the server's current version (null: the lesson is no longer
 * available to this learner).
 */
export function downloadState(local: number, server: number | null): DownloadState {
  if (server === null) return "unavailable";
  return server === local ? "current" : "outdated";
}

/** Approximate stored size of a JSON value in bytes (UTF-8). */
export function approximateBytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value) ?? "").length;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * How long a finished round waits for its device clean-up before showing the summary anyway.
 * IndexedDB writes take milliseconds; a hung one mustn't keep the learner on a status line.
 */
export const DONE_CLEANUP_WAIT_MS = 5_000;

/**
 * Resolves once `work` settles (fulfilled or rejected) or after `ms`, whichever comes first.
 * Never rejects: the caller only needs to know when it may go on.
 */
export function settleWithin(work: unknown, ms: number): Promise<void> {
  if (!(work instanceof Promise)) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    work.then(
      () => {
        clearTimeout(timer);
        resolve();
      },
      () => {
        clearTimeout(timer);
        resolve();
      },
    );
  });
}
