import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import {
  inviteInput,
  isSyntheticEmail,
  purposeAllowed,
  INVITE_PURPOSES,
} from "@/features/invites/invites";
import {
  PILOT_INVITE_MAX_DAYS,
  PILOT_TESTER_LIMIT,
  reservedPilotInviteWhere,
} from "@/features/invites/pilot-capacity";
import { hasPermission, ROLE_PERMISSIONS } from "@/lib/permissions/permissions";
import { retentionJobEnabled, runRetentionOnce } from "@/features/operations/retention-job";
import type { RoleKey } from "@/generated/prisma/enums";

describe("D-088 pilot tester invites", () => {
  it("keeps the D-086 limit at two testers", () => {
    expect(PILOT_TESTER_LIMIT).toBe(2);
    expect(PILOT_INVITE_MAX_DAYS).toBe(7);
  });

  it("requires pilot invites to be single-use and valid for 1-7 days", () => {
    const pilot = (extra: Record<string, unknown>) =>
      inviteInput.safeParse({ label: "Tester A", purpose: "PILOT_TESTER", ...extra });
    expect(pilot({ maxUses: 1, expiresInDays: 1 }).success).toBe(true);
    expect(pilot({ maxUses: "1", expiresInDays: "7" }).success).toBe(true);
    expect(pilot({ maxUses: 2, expiresInDays: 3 }).success).toBe(false);
    expect(pilot({ maxUses: 1, expiresInDays: 8 }).success).toBe(false);
    expect(pilot({ maxUses: 1, expiresInDays: 0 }).success).toBe(false);
    // The form default (30 days) is refused for a pilot invite: it must be chosen.
    expect(pilot({}).success).toBe(false);
    // Other purposes keep the D-041 limits.
    expect(
      inviteInput.safeParse({ label: "Synthetic", purpose: "SYNTHETIC", maxUses: 50 }).success,
    ).toBe(true);
    expect(inviteInput.parse({ label: "Old form" }).purpose).toBe("GENERAL");
    expect(inviteInput.safeParse({ label: "x y", purpose: "ADMIN" }).success).toBe(false);
  });

  it("accepts only synthetic and pilot invites on staging, and no pilot invites on production", () => {
    const allowed = (env: "staging" | "production" | null) =>
      INVITE_PURPOSES.filter((p) => purposeAllowed(p, env));
    expect(allowed("staging")).toEqual(["SYNTHETIC", "PILOT_TESTER"]);
    expect(allowed("production")).toEqual(["GENERAL", "SYNTHETIC"]);
    expect(allowed(null)).toEqual(["GENERAL", "SYNTHETIC", "PILOT_TESTER"]);
  });

  it("recognises synthetic emails by the @example.test domain only (D-056)", () => {
    expect(isSyntheticEmail("staging-check-1@example.test")).toBe(true);
    expect(isSyntheticEmail(" Someone@Example.Test ")).toBe(true);
    expect(isSyntheticEmail("someone@example.com")).toBe(false);
    expect(isSyntheticEmail("someone@example.test.evil.com")).toBe(false);
    expect(isSyntheticEmail("example.test@gmail.com")).toBe(false);
  });

  it("reserves only unused, unrevoked, unexpired pilot invites", () => {
    const now = new Date("2027-01-01T00:00:00Z");
    expect(reservedPilotInviteWhere(now)).toEqual({
      purpose: "PILOT_TESTER",
      revokedAt: null,
      uses: 0,
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    });
  });
});

describe("D-088 feedback deletion permissions", () => {
  it("lets Super Admin delete feedback and keeps every other role to triage", () => {
    const roles = Object.keys(ROLE_PERMISSIONS) as RoleKey[];
    const deleters = roles.filter((r) => hasPermission([r], "feedback:delete"));
    expect(deleters).toEqual(["SUPER_ADMIN"]);
    for (const role of ["SUPPORT", "MODERATOR", "CURRICULUM_EDITOR"] as RoleKey[])
      expect(hasPermission([role], "feedback:manage")).toBe(true);
  });
});

describe("D-088 retention job: staging only", () => {
  it("is scheduled on staging only", () => {
    expect(retentionJobEnabled({ APP_ENV: "staging" })).toBe(true);
    expect(retentionJobEnabled({ APP_ENV: "production" })).toBe(false);
    expect(retentionJobEnabled({})).toBe(false);
  });

  it("never touches a production database, even when called directly", async () => {
    const touched = vi.fn();
    const prisma = new Proxy({}, { get: () => touched }) as unknown as PrismaClient;
    expect(await runRetentionOnce(prisma, { env: { APP_ENV: "production" } })).toEqual({
      ran: false,
      reason: "production",
    });
    expect(await runRetentionOnce(prisma, { env: {} })).toEqual({
      ran: false,
      reason: "no-deployment",
    });
    expect(touched).not.toHaveBeenCalled();
  });
});

describe("D-088 error reporting is off on staging", () => {
  it("never sends a report from staging, even with SENTRY_DSN set", async () => {
    const { reportError } = await import("@/lib/monitoring/report");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("APP_ENV", "staging");
    vi.stubEnv("SENTRY_DSN", "https://k@o1.ingest.example.test/2");
    try {
      await reportError(new Error("boom"), { source: "server", path: "/x" });
      expect(fetchSpy).not.toHaveBeenCalled();
      vi.stubEnv("APP_ENV", "production");
      await reportError(new Error("boom"), { source: "server", path: "/x" });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllEnvs();
      fetchSpy.mockRestore();
      errorSpy.mockRestore();
    }
  });
});
