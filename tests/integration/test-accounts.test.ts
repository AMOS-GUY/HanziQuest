/**
 * D-103: e2e test accounts are found by their address shape, removed with their learning data,
 * and nothing else is touched.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  findTestAccounts,
  purgeTestAccounts,
  TestAccountsRefused,
} from "@/features/operations/test-accounts";
import { ensureRoles, testPrisma } from "./helpers";

const prisma = testPrisma();
const HOUR = 3_600_000;

beforeAll(async () => {
  await ensureRoles(prisma);
});
afterAll(async () => {
  await prisma.$disconnect();
});

const run = () => `r${randomUUID().replace(/-/g, "").slice(0, 8)}`;
let n = 0;
const e2e = (runId: string, label = "desktop") =>
  `e2e-${runId}-${label}-${Date.now()}-${++n}@hanziquest.test`;

async function user(email: string, extra: { createdAt?: Date; inviteId?: string } = {}) {
  const role = await prisma.role.findUniqueOrThrow({ where: { key: "LEARNER" } });
  const u = await prisma.user.create({
    data: {
      email,
      name: "T",
      ...extra,
      profile: { create: { displayName: "T" } },
      roles: { create: { roleId: role.id } },
    },
  });
  // Learning data that must go with the account.
  await prisma.dailyActivity.create({
    data: { userId: u.id, date: new Date("2026-12-01"), xpEarned: 10 },
  });
  return u.id;
}

describe("e2e test accounts", () => {
  it("dry run counts, apply deletes only this run's accounts and their data", async () => {
    const mine = run();
    const other = run();
    const a = await user(e2e(mine));
    const b = await user(e2e(mine, "mobile"));
    const staff = await user(e2e(mine, "editor"));
    const role = await prisma.role.findUniqueOrThrow({ where: { key: "CURRICULUM_EDITOR" } });
    await prisma.userRole.create({ data: { userId: staff, roleId: role.id } });
    const otherRun = await user(e2e(other));
    const real = await user(`learner-${randomUUID()}@hanziquest.test`);

    const dry = await purgeTestAccounts(prisma, { runId: mine, apply: false, reason: "test" });
    expect(dry).toMatchObject({ applied: false, accounts: 3, withStaffRoles: 1, deleted: 0 });
    expect(await prisma.user.count({ where: { id: { in: [a, b, staff] } } })).toBe(3);

    const done = await purgeTestAccounts(prisma, { runId: mine, apply: true, reason: "test" });
    expect(done).toMatchObject({ applied: true, accounts: 3, deleted: 3 });
    expect(await prisma.user.count({ where: { id: { in: [a, b, staff] } } })).toBe(0);
    expect(await prisma.dailyActivity.count({ where: { userId: { in: [a, b, staff] } } })).toBe(0);
    // Untouched: another run's account and a real one.
    expect(await prisma.user.count({ where: { id: { in: [otherRun, real] } } })).toBe(2);
    expect(await prisma.dailyActivity.count({ where: { userId: real } })).toBe(1);

    const audit = await prisma.auditLog.findFirst({
      where: { action: "test.accounts.delete" },
      orderBy: { createdAt: "desc" },
    });
    expect(audit?.after).toEqual({ count: 3, reason: "test" });
    expect(JSON.stringify(audit)).not.toContain("@hanziquest.test");

    await purgeTestAccounts(prisma, { runId: other, apply: true, reason: "test" });
  });

  it("never selects a pilot tester or a look-alike address", async () => {
    const r = run();
    const invite = await prisma.betaInvite.create({
      data: { codeHash: randomUUID(), label: "pilot", purpose: "PILOT_TESTER" },
    });
    const pilot = await user(e2e(r), { inviteId: invite.id });
    const lookAlike = await user(`e2e-${r}-desktop-123-1@hanziquest.test`); // not 13 digits
    const wrongDomain = await user(`e2e-${r}-desktop-${Date.now()}-1@example.test`);
    const found = await findTestAccounts(prisma, { runId: r });
    expect(found).toEqual([]);
    await purgeTestAccounts(prisma, { runId: r, apply: true, reason: "test" });
    expect(
      await prisma.user.count({ where: { id: { in: [pilot, lookAlike, wrongDomain] } } }),
    ).toBe(3);
  });

  it("createdBefore keeps a run that is still going", async () => {
    const r = run();
    const old = await user(e2e(r), { createdAt: new Date(Date.now() - 7 * HOUR) });
    const fresh = await user(e2e(r));
    const s = await purgeTestAccounts(prisma, {
      runId: r,
      createdBefore: new Date(Date.now() - 6 * HOUR),
      apply: true,
      reason: "test",
    });
    expect(s.deleted).toBe(1);
    expect(await prisma.user.findUnique({ where: { id: old } })).toBeNull();
    expect(await prisma.user.findUnique({ where: { id: fresh } })).not.toBeNull();
    await purgeTestAccounts(prisma, { runId: r, apply: true, reason: "test" });
  });

  it("refuses a database with a deployment marker", async () => {
    const r = run();
    const id = await user(e2e(r));
    const previous = await prisma.deploymentMarker.findUnique({ where: { id: 1 } });
    await prisma.deploymentMarker.deleteMany();
    await prisma.deploymentMarker.create({ data: { id: 1, environment: "staging" } });
    try {
      await expect(
        purgeTestAccounts(prisma, { runId: r, apply: true, reason: "test" }),
      ).rejects.toBeInstanceOf(TestAccountsRefused);
      expect(await prisma.user.findUnique({ where: { id } })).not.toBeNull();
    } finally {
      await prisma.deploymentMarker.deleteMany();
      if (previous) await prisma.deploymentMarker.create({ data: previous });
    }
    await purgeTestAccounts(prisma, { runId: r, apply: true, reason: "test" });
  });

  it("rejects a malformed run id instead of widening the match", async () => {
    await expect(
      purgeTestAccounts(prisma, { runId: "%", apply: true, reason: "test" }),
    ).rejects.toBeInstanceOf(TestAccountsRefused);
  });
});
