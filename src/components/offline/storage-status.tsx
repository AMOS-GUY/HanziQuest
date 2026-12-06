"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { formatBytes } from "@/features/offline/resume";

type Estimate = { usage: number; quota: number; persisted: boolean };

/**
 * How much this site stores on the device, and whether the browser may clear it under storage
 * pressure (D-108). Asking for persistent storage is the learner's choice; some browsers decide
 * on their own and say no.
 */
async function readEstimate(): Promise<Estimate | null> {
  if (!navigator.storage?.estimate) return null;
  const [e, persisted] = await Promise.all([
    navigator.storage.estimate(),
    navigator.storage.persisted ? navigator.storage.persisted() : Promise.resolve(false),
  ]);
  return { usage: e.usage ?? 0, quota: e.quota ?? 0, persisted };
}

export function StorageStatus() {
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void readEstimate().then((e) => !cancelled && setEstimate(e));
    return () => {
      cancelled = true;
    };
  }, []);

  if (!estimate) return null;
  const canPersist = "persist" in navigator.storage;
  const keep = async () => {
    await navigator.storage.persist();
    setAsked(true);
    setEstimate(await readEstimate());
  };
  return (
    <div className="text-muted-foreground flex flex-col gap-2 text-sm">
      <p>
        This app uses {formatBytes(estimate.usage)} on this device
        {estimate.quota ? ` (the browser allows about ${formatBytes(estimate.quota)})` : ""}.
      </p>
      {estimate.persisted ? (
        <p>Your browser keeps these downloads and unsynced results even when storage runs low.</p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <span>
            The browser may clear this data when the device is low on storage. Sync often.
          </span>
          {canPersist ? (
            <Button size="sm" variant="ghost" onClick={() => void keep()}>
              Ask to keep it
            </Button>
          ) : null}
          {asked ? <span role="status">The browser didn&apos;t allow it this time.</span> : null}
        </div>
      )}
    </div>
  );
}
