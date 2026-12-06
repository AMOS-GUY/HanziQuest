"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { clearRun, loadRun, saveRun, type RunProgress } from "@/features/offline/client/runs";

type Resume = RunProgress & { index: number };

/**
 * Loads and keeps the saved place of a run: a downloaded lesson or review round (D-108) or a
 * lesson practised online, which also remembers its server session (D-110). Writes are chained
 * so a late save can never bring back a run that was just finished.
 */
export function useOfflineRun(
  run: {
    userId: string;
    kind: "lesson" | "review" | "lesson-online";
    refId: string;
    exerciseIds: readonly string[];
    contentVersion?: number;
  } | null,
) {
  const [resume, setResume] = useState<Resume | null>();
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const finished = useRef(false);
  const userId = run?.userId;
  const kind = run?.kind;
  const refId = run?.refId;
  const version = run?.contentVersion;
  const idsKey = run?.exerciseIds.join(",");

  useEffect(() => {
    if (!userId || !kind || !refId || idsKey === undefined) return;
    let cancelled = false;
    void loadRun(userId, kind, refId, idsKey ? idsKey.split(",") : [], version)
      .catch(() => null)
      .then((r) => !cancelled && setResume(r));
    return () => {
      cancelled = true;
    };
  }, [userId, kind, refId, version, idsKey]);

  const onProgress = useCallback(
    (progress: RunProgress) => {
      if (!userId || !kind || !refId || finished.current) return;
      chain.current = chain.current
        .then(() =>
          finished.current
            ? undefined
            : saveRun(
                userId,
                kind,
                refId,
                // Offline runs complete by attempt ids, not by session (D-108): a later reload may
                // start another session, which must not drop their earlier attempts.
                kind === "lesson-online" ? progress : { ...progress, sessionId: undefined },
                version,
              ),
        )
        .catch(() => undefined);
    },
    [userId, kind, refId, version],
  );

  const finish = useCallback(() => {
    if (!userId || !kind || !refId) return Promise.resolve();
    finished.current = true;
    const done = chain.current.then(() => clearRun(userId, kind, refId)).catch(() => undefined);
    chain.current = done;
    return done;
  }, [userId, kind, refId]);

  return { resume, onProgress, finish };
}
