/**
 * D-088: the D-086 pilot enforced in code. Invite purposes, the lifetime limit of two pilot
 * testers (including concurrent requests), LEARNER-only testers, staging-only pilot close,
 * feedback deletion and the staging-only retention job.
 *
 * The pilot ledger is global, so each test starts from an empty pilot (no pilot invites or
 * registrations). Tests that need the staging marker set it and restore the previous one.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { RoleKey } from "@/generated/prisma/enums";
import { registerUser } from "@/features/authentication/register";
import { createInvite, hashCode, generateCode, revokeInvite } from "@/features/invites/invites";
import { pilotCapacity } from "@/features/invites/pilot-capacity";
import { DomainError, setUserRole, type Actor } from "@/features/administration/services";
import { closePilotAccounts, PilotCloseRefused } from "@/features/operations/pilot";
import { runRetentionOnce } from "@/features/operations/retention-job";
import { deleteFeedback, updateFeedbackStatus } from "@/features/feedback/feedback";
import { ROLE_PERMISSIONS } from "@/lib/permissions/permissions";
import { issuePasswordReset, resetPassword } from "@/features/account/password-reset";
import { verifyPassword } from "@/lib/auth/password";
import { ensureRoles, testPrisma, uniqueEmail } from "./helpers";

const prisma = testPrisma();
const DAY = 86_400_000;
const PASSWORD = "password-1234";
let admin: Actor;

async function account(roles: RoleKey[] = [], email = uniqueEmail("d088")) {
  const r = await registerUser(prisma, {
    acceptTerms: true,
    confirmAge: true,
    displayName: "D088",
    email,
    password: PASSWORD,
  });
  if (!r.ok) throw new Error(`setup: ${r.error}`);
  for (const key of roles.filter((k) => k !== "LEARNER")) {
    const role = await prisma.role.findUniqueOrThrow({ where: { key } });
    await prisma.userRole.create({ data: { userId: r.userId, roleId: role.id } });
  }
  return r.userId;
}

async function resetPilot() {
  await prisma.pilotTesterRegistration.deleteMany();
  await prisma.betaInvite.deleteMany({ where: { purpose: "PILOT_TESTER" } });
}

const pilotInvite = (label = "Tester", now?: Date) =>
  createInvite(
    prisma,
    admin,
    { label: `Pilot ${label}`, purpose: "PILOT_TESTER", maxUses: 1, expiresInDays: 7 },
    now,
    { environment: "staging" },
  );

/** Simulates an invite created outside the service (an operator mistake or a direct edit). */
async function rawPilotInvite() {
  const code = generateCode();
  await prisma.betaInvite.create({
    data: {
      codeHash: hashCode(code),
      label: "direct",
      purpose: "PILOT_TESTER",
      maxUses: 1,
      expiresAt: new Date(Date.now() + DAY),
    },
  });
  return code;
}

const signUp = (inviteCode: string, email = uniqueEmail("tester")) =>
  registerUser(
    prisma,
    {
      displayName: "Tester",
      email,
      password: PASSWORD,
      acceptTerms: true,
      confirmAge: true,
      inviteCode,
    },
    { environment: "staging" },
  );

async function withMarker<T>(environment: string | null, run: () => Promise<T>) {
  const previous = await prisma.deploymentMarker.findUnique({ where: { id: 1 } });
  await prisma.deploymentMarker.deleteMany();
  if (environment) await prisma.deploymentMarker.create({ data: { id: 1, environment } });
  try {
    return await run();
  } finally {
    await prisma.deploymentMarker.deleteMany();
    if (previous) await prisma.deploymentMarker.create({ data: previous });
  }
}

beforeAll(async () => {
  await ensureRoles(prisma);
  admin = { id: await account(["SUPER_ADMIN"]), roles: ["SUPER_ADMIN", "LEARNER"] };
});
beforeEach(resetPilot);
afterAll(async () => {
  await resetPilot();
  await prisma.$disconnect();
});

describe("pilot invite capacity (D-088)", () => {
  it("allows two open pilot invites, then refuses a third", async () => {
    await pilotInvite("A");
    await pilotInvite("B");
    await expect(pilotInvite("C")).rejects.toThrow(/limited to 2 testers/);
    expect(await pilotCapacity(prisma)).toMatchObject({ registered: 0, reserved: 2, available: 0 });
  });

  it("releases the reservation of a revoked or expired unused invite", async () => {
    const a = await pilotInvite("A");
    await pilotInvite("B");
    await revokeInvite(prisma, admin, a.invite.id);
    await pilotInvite("C"); // the revoked one's place
    await expect(pilotInvite("D")).rejects.toThrow(DomainError);

    await resetPilot();
    await pilotInvite("old", new Date(Date.now() - 8 * DAY)); // expired a day ago
    await pilotInvite("E");
    await pilotInvite("F");
    expect(await pilotCapacity(prisma)).toMatchObject({ reserved: 2, available: 0 });
  });

  it("never exceeds two when invites are created concurrently", async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 6 }, (_, i) => pilotInvite(`race-${i}`)),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    expect(await prisma.betaInvite.count({ where: { purpose: "PILOT_TESTER" } })).toBe(2);
  });

  it("refuses pilot invites that are multi-use or valid for more than 7 days", async () => {
    const make = (extra: Record<string, unknown>) =>
      createInvite(prisma, admin, { label: "Bad", purpose: "PILOT_TESTER", ...extra }, undefined, {
        environment: "staging",
      });
    await expect(make({ maxUses: 2, expiresInDays: 7 })).rejects.toThrow();
    await expect(make({ maxUses: 1, expiresInDays: 30 })).rejects.toThrow();
    expect(await prisma.betaInvite.count({ where: { purpose: "PILOT_TESTER" } })).toBe(0);
  });

  it("accepts only synthetic and pilot invites on staging, and no pilot invites on production", async () => {
    await expect(
      createInvite(prisma, admin, { label: "General" }, undefined, { environment: "staging" }),
    ).rejects.toThrow(/synthetic and pilot tester invites only/);
    await expect(
      createInvite(
        prisma,
        admin,
        { label: "Pilot", purpose: "PILOT_TESTER", maxUses: 1, expiresInDays: 3 },
        undefined,
        { environment: "production" },
      ),
    ).rejects.toThrow(/staging pilot only/);
  });
});

describe("pilot tester registration (D-088)", () => {
  it("registers two testers, refuses a third, and keeps the slots after account deletion", async () => {
    const first = await signUp((await pilotInvite("A")).code);
    const second = await signUp((await pilotInvite("B")).code);
    expect(first.ok && second.ok).toBe(true);
    expect(await pilotCapacity(prisma)).toMatchObject({ registered: 2, reserved: 0, available: 0 });
    await expect(pilotInvite("C")).rejects.toThrow(/2 registered/);

    // Even an invite created behind the service's back can't take a third slot.
    const extra = await rawPilotInvite();
    expect(await signUp(extra)).toEqual({ ok: false, error: "pilot_full" });
    expect(
      (await prisma.betaInvite.findUniqueOrThrow({ where: { codeHash: hashCode(extra) } })).uses,
    ).toBe(0);

    // Deleting a tester's account doesn't free the slot.
    if (first.ok) await prisma.user.delete({ where: { id: first.userId } });
    expect(await prisma.pilotTesterRegistration.count()).toBe(2);
    await expect(pilotInvite("replacement")).rejects.toThrow(DomainError);
    expect(await signUp(await rawPilotInvite())).toEqual({ ok: false, error: "pilot_full" });
  });

  it("never registers more than two testers from concurrent sign-ups", async () => {
    const codes = await Promise.all(Array.from({ length: 5 }, rawPilotInvite));
    const results = await Promise.all(codes.map((code) => signUp(code)));
    expect(results.filter((r) => r.ok)).toHaveLength(2);
    expect(results.filter((r) => !r.ok)).toEqual(
      Array.from({ length: 3 }, () => ({ ok: false, error: "pilot_full" })),
    );
    expect(await prisma.pilotTesterRegistration.count()).toBe(2);
    expect(await prisma.betaInvite.count({ where: { purpose: "PILOT_TESTER", uses: 1 } })).toBe(2);
  });

  it("doesn't use a slot or the invite when the sign-up fails", async () => {
    const taken = uniqueEmail("taken");
    await account([], taken);
    const { invite, code } = await pilotInvite("A");
    expect(await signUp(code, taken)).toEqual({ ok: false, error: "email_taken" });
    const noAge = await registerUser(
      prisma,
      {
        displayName: "T",
        email: uniqueEmail("t"),
        password: PASSWORD,
        acceptTerms: true,
        inviteCode: code,
      },
      { environment: "staging" },
    );
    expect(noAge.ok).toBe(false);
    expect(await prisma.pilotTesterRegistration.count()).toBe(0);
    expect((await prisma.betaInvite.findUniqueOrThrow({ where: { id: invite.id } })).uses).toBe(0);
    expect((await signUp(code)).ok).toBe(true);
  });

  it("refuses an expired or revoked pilot invite", async () => {
    const old = await pilotInvite("old", new Date(Date.now() - 8 * DAY));
    expect(await signUp(old.code)).toEqual({ ok: false, error: "invite_invalid" });
    const revoked = await pilotInvite("revoked");
    await revokeInvite(prisma, admin, revoked.invite.id);
    expect(await signUp(revoked.code)).toEqual({ ok: false, error: "invite_invalid" });
    expect(await prisma.pilotTesterRegistration.count()).toBe(0);
  });

  it("requires an invite on staging, and refuses general invites there and pilot invites on production", async () => {
    const base = { displayName: "S", password: PASSWORD, acceptTerms: true, confirmAge: true };
    expect(
      await registerUser(prisma, { ...base, email: uniqueEmail("s") }, { environment: "staging" }),
    ).toEqual({ ok: false, error: "invite_invalid" });
    const general = await createInvite(prisma, admin, { label: "General" }, undefined, {
      environment: null,
    });
    expect(
      await registerUser(
        prisma,
        { ...base, email: uniqueEmail("s"), inviteCode: general.code },
        { environment: "staging" },
      ),
    ).toEqual({ ok: false, error: "invite_invalid" });
    const pilot = await pilotInvite("A");
    expect(
      await registerUser(
        prisma,
        { ...base, email: uniqueEmail("s"), inviteCode: pilot.code },
        { environment: "production", requireInvite: true },
      ),
    ).toEqual({ ok: false, error: "invite_invalid" });
    expect(await prisma.pilotTesterRegistration.count()).toBe(0);
  });
});

describe("synthetic invites (D-056)", () => {
  it("need an @example.test email and never use a pilot slot", async () => {
    const { invite, code } = await createInvite(
      prisma,
      admin,
      { label: "Acceptance suite", purpose: "SYNTHETIC", maxUses: 10, expiresInDays: 2 },
      undefined,
      { environment: "staging" },
    );
    const base = { displayName: "Syn", password: PASSWORD, acceptTerms: true, confirmAge: true };
    const real = await registerUser(
      prisma,
      { ...base, email: uniqueEmail("real"), inviteCode: code },
      { environment: "staging" },
    );
    expect(real).toEqual({ ok: false, error: "synthetic_email_required" });
    for (let i = 0; i < 3; i += 1) {
      const synthetic = await registerUser(
        prisma,
        { ...base, email: `staging-check-${randomUUID()}@example.test`, inviteCode: code },
        { environment: "staging" },
      );
      expect(synthetic.ok).toBe(true);
    }
    expect((await prisma.betaInvite.findUniqueOrThrow({ where: { id: invite.id } })).uses).toBe(3);
    expect(await pilotCapacity(prisma)).toMatchObject({ registered: 0, available: 2 });
  });
});

describe("pilot testers stay LEARNER only (D-088)", () => {
  it("refuses every staff role for a pilot tester and allows them for other accounts", async () => {
    const tester = await signUp((await pilotInvite("A")).code);
    if (!tester.ok) throw new Error("setup");
    const staffRoles = (Object.keys(ROLE_PERMISSIONS) as RoleKey[]).filter((r) => r !== "LEARNER");
    for (const role of staffRoles)
      await expect(setUserRole(prisma, admin, tester.userId, role, true)).rejects.toThrow(
        /Learner only/,
      );
    expect(
      await prisma.userRole.count({
        where: { userId: tester.userId, role: { key: { not: "LEARNER" } } },
      }),
    ).toBe(0);
    const other = await account();
    expect(await setUserRole(prisma, admin, other, "SUPPORT", true)).toEqual({ changed: true });
  });
});

describe("pilot tester password recovery (D-089)", () => {
  it("resets a tester's password with a staff link without using a slot or an invite", async () => {
    const tester = await signUp((await pilotInvite("A")).code);
    if (!tester.ok) throw new Error("setup");
    const before = await pilotCapacity(prisma, new Date());
    const invites = await prisma.betaInvite.count({ where: { purpose: "PILOT_TESTER" } });
    const { token } = await issuePasswordReset(prisma, admin, tester.userId, {
      reason: "Pilot tester locked out, confirmed from the account address",
    });
    await resetPassword(prisma, token, {
      newPassword: "a-new-password-5678",
      confirmPassword: "a-new-password-5678",
    });
    const user = await prisma.user.findUniqueOrThrow({ where: { id: tester.userId } });
    expect(await verifyPassword("a-new-password-5678", user.passwordHash!)).toBe(true);
    expect(await verifyPassword(PASSWORD, user.passwordHash!)).toBe(false);
    // Same account: no new registration, no new invite, the slot count unchanged.
    expect(await pilotCapacity(prisma, new Date())).toEqual(before);
    expect(before.registered).toBe(1);
    expect(await prisma.betaInvite.count({ where: { purpose: "PILOT_TESTER" } })).toBe(invites);
    expect(
      await prisma.userRole.count({
        where: { userId: tester.userId, role: { key: { not: "LEARNER" } } },
      }),
    ).toBe(0);
    // Single use, and the audit entries never hold the token or a password.
    await expect(
      resetPassword(prisma, token, {
        newPassword: "another-password-9",
        confirmPassword: "another-password-9",
      }),
    ).rejects.toMatchObject({ code: "not_found" });
    const audits = await prisma.auditLog.findMany({
      where: {
        entityId: tester.userId,
        action: { in: ["user.password.reset_link", "user.password.reset"] },
      },
    });
    expect(audits.map((a) => a.action).sort()).toEqual([
      "user.password.reset",
      "user.password.reset_link",
    ]);
    const serialized = JSON.stringify(audits);
    expect(serialized).not.toContain(token);
    expect(serialized).not.toContain("a-new-password-5678");
  });
});

describe("pilot close (D-087, D-088)", () => {
  it("refuses unmarked and production databases", async () => {
    const endedOn = new Date(Date.now() - DAY);
    for (const marker of [null, "production", "qa"])
      await withMarker(marker, () =>
        expect(closePilotAccounts(prisma, { endedOn, apply: true })).rejects.toBeInstanceOf(
          PilotCloseRefused,
        ),
      );
  });

  it("finds testers by registration history, keeps staff and synthetic accounts", async () => {
    const a = await signUp((await pilotInvite("A")).code);
    const b = await signUp((await pilotInvite("B")).code);
    if (!a.ok || !b.ok) throw new Error("setup");
    // A role forced in directly (bypassing the service) doesn't exempt a tester.
    const support = await prisma.role.findUniqueOrThrow({ where: { key: "SUPPORT" } });
    await prisma.userRole.create({ data: { userId: b.userId, roleId: support.id } });
    const device = await prisma.device.create({
      data: { userId: a.userId, clientId: randomUUID(), userAgent: "test-agent" },
    });
    const note = await prisma.feedback.create({
      data: { userId: a.userId, kind: "BUG", message: `pilot-${randomUUID()}` },
    });
    const staff = await account(["CONTENT_REVIEWER"]);
    const synthetic = await account([], `staging-check-${randomUUID()}@example.test`);

    const now = new Date();
    const endedOn = new Date(now.getTime() - 5 * DAY);
    await withMarker("staging", async () => {
      const dry = await closePilotAccounts(prisma, { endedOn, apply: false, now });
      expect(dry).toMatchObject({ applied: false, accounts: 2, overdue: false });
      // The shared test database has other learner accounts; they are counted, not deleted.
      expect(dry.unexpected).toBeGreaterThan(0);
      expect(await prisma.user.count({ where: { id: { in: [a.userId, b.userId] } } })).toBe(2);

      const applied = await closePilotAccounts(prisma, { endedOn, apply: true, now });
      expect(applied).toMatchObject({ applied: true, accounts: 2 });
    });
    expect(await prisma.user.count({ where: { id: { in: [a.userId, b.userId] } } })).toBe(0);
    expect(await prisma.device.findUnique({ where: { id: device.id } })).toBeNull();
    expect((await prisma.feedback.findUniqueOrThrow({ where: { id: note.id } })).userId).toBeNull();
    expect(await prisma.user.count({ where: { id: { in: [staff, synthetic] } } })).toBe(2);
    expect(await prisma.pilotTesterRegistration.count()).toBe(2); // slots stay used
    const audit = await prisma.auditLog.findFirst({
      where: { action: "pilot.account.delete", entityId: a.userId },
    });
    expect(audit?.after).toEqual({ pilotEndedOn: endedOn.toISOString().slice(0, 10) });
    expect(audit?.ipAddress).toBeNull();
  });
});

describe("feedback deletion (D-088)", () => {
  async function feedbackFrom(userId: string, message = `secret-${randomUUID()}`) {
    return prisma.feedback.create({
      data: { userId, kind: "BUG", message, pagePath: "/learn", staffNote: "note-text" },
    });
  }

  it("lets Super Admin delete and refuses every other role", async () => {
    const learner = await account();
    const roles = Object.keys(ROLE_PERMISSIONS) as RoleKey[];
    for (const role of roles) {
      const item = await feedbackFrom(learner);
      const actor = { id: await account([role]), roles: [role] };
      const attempt = deleteFeedback(
        prisma,
        actor,
        { feedbackId: item.id },
        {
          reason: "DATA_SUBJECT_REQUEST",
        },
      );
      if (role === "SUPER_ADMIN") expect(await attempt).toEqual({ deleted: 1 });
      else {
        await expect(attempt).rejects.toThrow(/permission to delete feedback/);
        expect(await prisma.feedback.findUnique({ where: { id: item.id } })).not.toBeNull();
      }
    }
  });

  it("keeps triage for SUPPORT and MODERATOR", async () => {
    const item = await feedbackFrom(await account());
    for (const role of ["SUPPORT", "MODERATOR"] as RoleKey[]) {
      const actor = { id: await account([role]), roles: [role] };
      await updateFeedbackStatus(prisma, actor, item.id, { status: "TRIAGED" });
    }
    expect((await prisma.feedback.findUniqueOrThrow({ where: { id: item.id } })).status).toBe(
      "TRIAGED",
    );
  });

  it("deletes one item or all of an account's, and the audit never holds the message", async () => {
    const learner = await account();
    const other = await account();
    const secret = `do-not-keep-${randomUUID()}`;
    const one = await feedbackFrom(learner, secret);
    await feedbackFrom(learner, secret);
    await feedbackFrom(learner, secret);
    const kept = await feedbackFrom(other);

    await deleteFeedback(
      prisma,
      admin,
      { feedbackId: one.id },
      { reason: "CONTAINS_PERSONAL_DATA" },
    );
    expect(
      await deleteFeedback(prisma, admin, { userId: learner }, { reason: "DATA_SUBJECT_REQUEST" }),
    ).toEqual({ deleted: 2 });
    expect(await prisma.feedback.count({ where: { userId: learner } })).toBe(0);
    expect(await prisma.feedback.findUnique({ where: { id: kept.id } })).not.toBeNull();

    const entries = await prisma.auditLog.findMany({
      where: { action: "feedback.delete", actorId: admin.id },
    });
    expect(entries.length).toBeGreaterThanOrEqual(3);
    const serialised = JSON.stringify(entries);
    expect(serialised).not.toContain(secret);
    expect(serialised).not.toContain("note-text");
    expect(serialised).not.toContain("/learn");
    const single = entries.find((e) => e.entityId === one.id);
    expect(single?.after).toEqual({ reason: "CONTAINS_PERSONAL_DATA", scope: "item" });
  });

  it("refuses free-text reasons and unknown items", async () => {
    const item = await feedbackFrom(await account());
    await expect(
      deleteFeedback(prisma, admin, { feedbackId: item.id }, { reason: "because I said so" }),
    ).rejects.toThrow();
    await expect(
      deleteFeedback(prisma, admin, { feedbackId: "missing" }, { reason: "DATA_SUBJECT_REQUEST" }),
    ).rejects.toThrow(/not found/);
    expect(await prisma.feedback.findUnique({ where: { id: item.id } })).not.toBeNull();
  });
});

describe("automatic retention job: staging only (D-088)", () => {
  it("applies the schedule on a ready staging database and never on production", async () => {
    const learner = await account();
    const old = await prisma.feedback.create({
      data: {
        userId: learner,
        kind: "IDEA",
        message: "old enough",
        createdAt: new Date(Date.now() - 91 * DAY),
      },
    });
    const audit = await prisma.auditLog.create({
      data: { action: "test.old", entityType: "Test", createdAt: new Date(Date.now() - 91 * DAY) },
    });
    const bucket = await prisma.rateLimitBucket.create({
      data: { key: `test:${randomUUID()}`, count: 1, resetAt: new Date(Date.now() - 1000) },
    });

    // Production never runs it, even with a production marker.
    await withMarker("production", async () => {
      expect(
        await runRetentionOnce(prisma, { env: { APP_ENV: "production" }, expected: null }),
      ).toEqual({ ran: false, reason: "production" });
    });
    expect(await prisma.feedback.findUnique({ where: { id: old.id } })).not.toBeNull();

    // A staging deployment on a database marked for production isn't ready: nothing runs.
    await withMarker("production", async () => {
      expect(
        await runRetentionOnce(prisma, { env: { APP_ENV: "staging" }, expected: null }),
      ).toEqual({ ran: false, reason: "not-ready" });
    });

    await withMarker("staging", async () => {
      const result = await runRetentionOnce(prisma, {
        env: { APP_ENV: "staging" },
        expected: null,
      });
      expect(result.ran).toBe(true);
    });
    expect(await prisma.feedback.findUnique({ where: { id: old.id } })).toBeNull();
    expect(await prisma.auditLog.findUnique({ where: { id: audit.id } })).toBeNull();
    expect(await prisma.rateLimitBucket.findUnique({ where: { key: bucket.key } })).toBeNull();
  });
});
