/** Offline runs and sync states (D-108): the pure rules behind resume and download status. */
import { describe, expect, it } from "vitest";
import {
  approximateBytes,
  downloadState,
  flushStopReason,
  formatBytes,
  keepKnownResults,
  MAX_RUN_ATTEMPTS,
  mergeAttemptIds,
  resumeIndex,
} from "@/features/offline/resume";

const ids = ["a", "b", "c", "d"];

describe("resumeIndex", () => {
  it("starts normally when nothing was answered", () => {
    expect(resumeIndex(ids, {})).toBeNull();
  });

  it("continues at the first exercise without a result", () => {
    expect(resumeIndex(ids, { a: "GOOD", b: "TRY_AGAIN" })).toBe(2);
    expect(resumeIndex(ids, { a: "GOOD", c: "GOOD" })).toBe(1);
  });

  it("returns to a skipped exercise when everything else is answered", () => {
    expect(resumeIndex(ids, { a: "GOOD", b: "SKIPPED", c: "GOOD", d: "GOOD" })).toBe(1);
  });

  it("starts normally when every exercise has a result", () => {
    expect(resumeIndex(ids, { a: "GOOD", b: "GOOD", c: "GOOD", d: "GOOD" })).toBeNull();
  });

  it("ignores results for exercises that are no longer in the lesson", () => {
    const kept = keepKnownResults(ids, { a: "GOOD", gone: "GOOD" });
    expect(kept).toEqual({ a: "GOOD" });
    expect(resumeIndex(ids, kept)).toBe(1);
  });
});

describe("mergeAttemptIds", () => {
  it("keeps order, drops repeats and caps at the sync limit, newest kept", () => {
    expect(mergeAttemptIds(["1", "2"], ["2", "3"])).toEqual(["1", "2", "3"]);
    const many = Array.from({ length: MAX_RUN_ATTEMPTS + 5 }, (_, i) => String(i));
    const merged = mergeAttemptIds(many, ["new"]);
    expect(merged).toHaveLength(MAX_RUN_ATTEMPTS);
    expect(merged.at(-1)).toBe("new");
    expect(merged[0]).toBe("6");
  });
});

describe("sync stop reasons", () => {
  it("tells a lost connection, an expired sign-in and a server problem apart", () => {
    expect(flushStopReason(null)).toBe("offline");
    expect(flushStopReason(401)).toBe("signed-out");
    expect(flushStopReason(403)).toBe("signed-out");
    expect(flushStopReason(429)).toBe("server");
    expect(flushStopReason(503)).toBe("server");
  });
});

describe("downloads", () => {
  it("compares the downloaded version with the server's", () => {
    expect(downloadState(3, 3)).toBe("current");
    expect(downloadState(3, 4)).toBe("outdated");
    expect(downloadState(3, null)).toBe("unavailable");
  });

  it("estimates sizes in UTF-8 bytes", () => {
    expect(approximateBytes({ a: "你" })).toBe(new TextEncoder().encode('{"a":"你"}').length);
    expect(formatBytes(500)).toBe("500 B");
    expect(formatBytes(2048)).toBe("2 KB");
    expect(formatBytes(3 * 1024 * 1024)).toBe("3.0 MB");
  });
});
