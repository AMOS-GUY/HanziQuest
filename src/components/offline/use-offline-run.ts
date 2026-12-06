"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { clearRun, loadRun, saveRun, type RunProgress } from "@/features/offline/client/runs";

type Resume = RunProgress & { index: number };

/**
 * Loads and keeps the saved place of an offline run (D-108). Writes are chained so a late save
 * can never bring back a run that was just finished.
 */
export function useOfflineRun(
  run: {
    userId: string;
    kind: "lesson" | "review";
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
          finished.current ? undefined : saveRun(userId, kind, refId, progress, version),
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
