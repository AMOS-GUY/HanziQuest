import { describe, expect, it } from "vitest";
import { RateLimiter } from "@/lib/security/rate-limit";

describe("RateLimiter", () => {
  it("allows up to the limit within a window, then blocks", () => {
    let now = 0;
    const limiter = new RateLimiter(3, 1000, () => now);
    expect(limiter.consume("k").allowed).toBe(true);
    expect(limiter.consume("k").allowed).toBe(true);
    const third = limiter.consume("k");
    expect(third.allowed).toBe(true);
    expect(third.remaining).toBe(0);
    const fourth = limiter.consume("k");
    expect(fourth.allowed).toBe(false);
    expect(fourth.retryAfterSeconds).toBe(1);

    now = 1000;
    expect(limiter.consume("k").allowed).toBe(true);
  });

  it("tracks keys independently and supports reset", () => {
    const limiter = new RateLimiter(1, 1000, () => 0);
    expect(limiter.consume("a").allowed).toBe(true);
    expect(limiter.consume("b").allowed).toBe(true);
    expect(limiter.consume("a").allowed).toBe(false);
    limiter.reset("a");
    expect(limiter.consume("a").allowed).toBe(true);
  });
});

describe("shared-store keys and cleanup (D-087)", () => {
  it("stores a keyed hash instead of the email or IP, keeping the limit name", async () => {
    const { storedBucketKey } = await import("@/lib/security/rate-limit");
    const raw = "login:mei@example.test|203.0.113.7";
    const stored = storedBucketKey(raw, "secret-a");
    expect(stored).toMatch(/^login:[0-9a-f]{64}$/);
    expect(stored).not.toContain("mei");
    expect(stored).not.toContain("203.0.113.7");
    expect(storedBucketKey(raw, "secret-a")).toBe(stored);
    expect(storedBucketKey(raw, "secret-b")).not.toBe(stored);
    expect(storedBucketKey("login:other@example.test|203.0.113.7", "secret-a")).not.toBe(stored);
  });

  it("deletes expired buckets at most once per interval per instance", async () => {
    const { bucketCleanupDue, BUCKET_CLEANUP_INTERVAL_MS } =
      await import("@/lib/security/rate-limit");
    const start = 1_000_000_000_000;
    expect(bucketCleanupDue(start)).toBe(true);
    expect(bucketCleanupDue(start + BUCKET_CLEANUP_INTERVAL_MS - 1)).toBe(false);
    expect(bucketCleanupDue(start + BUCKET_CLEANUP_INTERVAL_MS)).toBe(true);
  });
});
