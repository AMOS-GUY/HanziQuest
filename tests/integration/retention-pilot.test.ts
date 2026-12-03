/**
 * The approved retention schedule (D-087): 90-day audit records and feedback, automatic removal
 * of expired rate-limit buckets, what account deletion leaves behind, and pilot-end deletion.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { registerUser } from "@/features/authentication/register";
import { deleteAccount } from "@/features/account/account";
import {
  APPROVED_RETENTION,
  applyApprovedRetention,
  pruneOperationalData,
} from "@/features/operations/retention";
import { runRetentionOnce } from "@/features/operations/retention-job";
import {
  closePilotAccounts,
  PilotCloseRefused,
  pilotDeletionDeadline,
} from "@/features/operations/pilot";
import { ensureRoles, testPrisma, uniqueEmail } from "./helpers";

const prisma = testPrisma();
const DAY = 86_400_000;
const PASSWORD = "password-1234";

beforeAll(async () => {
  await ensureRoles(prisma);
});
afterAll(async () => {
  await prisma.$disconnect();
});

async function learner(name: string) {
  const r = await registerUser(prisma, {
    displayName: name,
    email: uniqueEmail(name.toLowerCase()),
    password: PASSWORD,
  });
  if (!r.ok) throw new Error("setup");
  return r.userId;
}

describe("approved schedule (90 days for audit records and feedback)", () => {
  it("deletes records just past 90 days and keeps those just inside", async () => {
    expect(APPROVED_RETENTION).toEqual({
      auditDays: 90,
      feedbackDays: 90,
      pilotAccountDaysAfterEnd: 30,
      backupDays: 30,
    });
    const now = new Date();
    const tag = `retention-${randomUUID()}`;
    const at = (days: number) => new Date(now.getTime() - days * DAY);
    await prisma.auditLog.createMany({
      data: [
        { action: `${tag}-old`, entityType: "Test", createdAt: at(90.01) },
        { action: `${tag}-new`, entityType: "Test", createdAt: at(89.99) },
      ],
    });
    await prisma.feedback.createMany({
      data: [
        { kind: "BUG", message: `${tag}-old`, createdAt: at(90.01) },
        { kind: "BUG", message: `${tag}-new`, createdAt: at(89.99), status: "RESOLVED" },
      ],
    });

    const result = await applyApprovedRetention(prisma, now);
    expect(result.applied).toBe(true);
    expect(await prisma.auditLog.count({ where: { action: `${tag}-old` } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: `${tag}-new` } })).toBe(1);
    expect(await prisma.feedback.count({ where: { message: `${tag}-old` } })).toBe(0);
    expect(await prisma.feedback.count({ where: { message: `${tag}-new` } })).toBe(1);

    // A run with nothing to delete leaves no audit noise.
    const prunes = await prisma.auditLog.count({ where: { action: "ops.prune" } });
    const again = await applyApprovedRetention(prisma, now);
    expect(again.counts.auditLog + again.counts.feedback).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: "ops.prune" } })).toBe(prunes);
  });

  it("refuses a feedback period shorter than the minimum", async () => {
    await expect(pruneOperationalData(prisma, { feedbackDays: 7, apply: false })).rejects.toThrow();
  });

  it("removes expired rate-limit buckets and keeps live ones", async () => {
    const now = new Date();
    const expired = `test:${randomUUID()}`;
    const live = `test:${randomUUID()}`;
    await prisma.rateLimitBucket.createMany({
      data: [
        { key: expired, count: 3, resetAt: new Date(now.getTime() - 1000) },
        { key: live, count: 1, resetAt: new Date(now.getTime() + 60_000) },
      ],
    });
    await applyApprovedRetention(prisma, now);
    expect(await prisma.rateLimitBucket.findUnique({ where: { key: expired } })).toBeNull();
    expect(await prisma.rateLimitBucket.findUnique({ where: { key: live } })).not.toBeNull();
    await prisma.rateLimitBucket.delete({ where: { key: live } });
  });
});

describe("account deletion", () => {
  it("removes learning data; audit records and feedback stay unlinked until they expire", async () => {
    const id = await learner("Leaver");
    const feedback = await prisma.feedback.create({
      data: { userId: id, kind: "IDEA", message: `keep-${randomUUID()}` },
    });
    await deleteAccount(
      prisma,
      id,
      { password: PASSWORD, confirm: "DELETE" },
      { ip: "203.0.113.9" },
    );

    expect(await prisma.user.findUnique({ where: { id } })).toBeNull();
    expect(await prisma.profile.count({ where: { userId: id } })).toBe(0);
    const left = await prisma.feedback.findUniqueOrThrow({ where: { id: feedback.id } });
    expect(left.userId).toBeNull();
    // The register and delete entries keep the account id as the entity (no actor link).
    const entries = await prisma.auditLog.findMany({ where: { entityId: id } });
    expect(entries.map((e) => e.action).sort()).toEqual(["user.delete.self", "user.register"]);
    expect(entries.every((e) => e.actorId === null)).toBe(true);
  });
});

describe("pilot end (30 days after the recorded end date)", () => {
  it("computes the deadline and refuses a future end date", async () => {
    const endedOn = new Date("2027-01-31T00:00:00Z");
    expect(pilotDeletionDeadline(endedOn).toISOString()).toBe("2027-03-02T00:00:00.000Z");
    await expect(
      closePilotAccounts(prisma, { endedOn, apply: false, now: new Date("2027-01-30T00:00:00Z") }),
    ).rejects.toBeInstanceOf(PilotCloseRefused);
  });

  it("deletes learner-only accounts and their data, and keeps staff accounts", async () => {
    const first = await learner("PilotA");
    const second = await learner("PilotB");
    const staff = await learner("Staff");
    const reviewer = await prisma.role.findUniqueOrThrow({ where: { key: "CONTENT_REVIEWER" } });
    await prisma.userRole.create({ data: { userId: staff, roleId: reviewer.id } });
    const device = await prisma.device.create({
      data: { userId: first, clientId: randomUUID(), userAgent: "test-agent" },
    });
    const note = await prisma.feedback.create({
      data: { userId: second, kind: "BUG", message: `pilot-${randomUUID()}` },
    });

    const now = new Date();
    const endedOn = new Date(now.getTime() - 5 * DAY);
    const dry = await closePilotAccounts(prisma, { endedOn, apply: false, now });
    expect(dry.applied).toBe(false);
    expect(dry.accounts).toBeGreaterThanOrEqual(2);
    expect(dry.overdue).toBe(false);
    expect(await prisma.user.count({ where: { id: { in: [first, second] } } })).toBe(2);

    const applied = await closePilotAccounts(prisma, { endedOn, apply: true, now });
    expect(applied.applied).toBe(true);
    expect(await prisma.user.count({ where: { id: { in: [first, second] } } })).toBe(0);
    expect(await prisma.device.findUnique({ where: { id: device.id } })).toBeNull();
    expect(await prisma.user.findUnique({ where: { id: staff } })).not.toBeNull();
    expect((await prisma.feedback.findUniqueOrThrow({ where: { id: note.id } })).userId).toBeNull();
    const audit = await prisma.auditLog.findFirst({
      where: { action: "pilot.account.delete", entityId: first },
    });
    expect(audit?.after).toEqual({ pilotEndedOn: endedOn.toISOString().slice(0, 10) });
    expect(audit?.ipAddress).toBeNull();

    const overdue = await closePilotAccounts(prisma, {
      endedOn,
      apply: false,
      now: new Date(endedOn.getTime() + 31 * DAY),
    });
    expect(overdue.overdue).toBe(true);
  });
});

describe("automatic retention job", () => {
  it("does nothing outside a hosted deployment, or on a database not marked for it", async () => {
    expect(await runRetentionOnce(prisma, { env: {} })).toEqual({
      ran: false,
      reason: "no-deployment",
    });
    // The test database carries no staging marker, so it isn't ready for "staging".
    expect(await runRetentionOnce(prisma, { env: { APP_ENV: "staging" }, expected: null })).toEqual(
      { ran: false, reason: "not-ready" },
    );
  });
});
