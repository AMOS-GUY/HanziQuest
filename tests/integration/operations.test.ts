/** M9: operations status and retention. */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { registerUser } from "@/features/authentication/register";
import { operationsStatus } from "@/features/operations/status";
import { pruneOperationalData } from "@/features/operations/retention";
import { checkReadiness, expectedMigrations } from "@/features/operations/health";
import { guardDatabase, markerState } from "@/features/operations/environment";
import { ensureRoles, testPrisma, uniqueEmail } from "./helpers";

const prisma = testPrisma();
let userId: string;
let deviceId: string;

beforeAll(async () => {
  await ensureRoles(prisma);
  const r = await registerUser(prisma, {
    acceptTerms: true,
    confirmAge: true,
    displayName: "Ops",
    email: uniqueEmail("ops"),
    password: "password-1234",
  });
  if (!r.ok) throw new Error("setup");
  userId = r.userId;
  deviceId = (await prisma.device.create({ data: { userId, clientId: randomUUID() } })).id;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("operations status", () => {
  it("reports migrations, stuck sync events and configuration without values", async () => {
    const before = await operationsStatus(prisma);
    expect(before.migrations.applied).toBeGreaterThanOrEqual(10);
    expect(before.migrations.incomplete).toBe(0);
    expect(before.database.latencyMs).toBeGreaterThanOrEqual(0);

    const old = new Date(Date.now() - 60 * 60_000);
    await prisma.syncEvent.create({
      data: {
        id: randomUUID(),
        userId,
        deviceId,
        type: "attempt",
        payload: {},
        clientCreatedAt: old,
        receivedAt: old,
      },
    });
    const after = await operationsStatus(prisma);
    expect(after.sync.stuck).toBe(before.sync.stuck + 1);
    // Configuration issues carry names and problems only.
    for (const issue of after.configuration) {
      expect(Object.keys(issue).sort()).toEqual(["fatal", "name", "problem"]);
    }
    expect(JSON.stringify(after)).not.toContain(process.env.TEST_DATABASE_URL!);
  });
});

describe("retention", () => {
  it("only reports in a dry run, refuses too-short periods, and audits an applied prune", async () => {
    const now = new Date();
    const ancient = new Date(now.getTime() - 400 * 86_400_000);
    const marker = `ops-test-${randomUUID()}`;
    await prisma.auditLog.create({
      data: { actorId: null, action: marker, entityType: "Test", createdAt: ancient },
    });
    await prisma.syncEvent.create({
      data: {
        id: randomUUID(),
        userId,
        deviceId,
        type: "attempt",
        payload: {},
        status: "PROCESSED",
        clientCreatedAt: ancient,
        receivedAt: ancient,
      },
    });

    // Reset links: an expired one is pruned, a live one is kept.
    const expiredLink = await prisma.passwordResetToken.create({
      data: { userId, tokenHash: `expired-${marker}`, expiresAt: ancient },
    });
    const liveLink = await prisma.passwordResetToken.create({
      data: { userId, tokenHash: `live-${marker}`, expiresAt: new Date(now.getTime() + 3_600_000) },
    });

    await expect(pruneOperationalData(prisma, { auditDays: 5, apply: false })).rejects.toThrow();

    const dry = await pruneOperationalData(prisma, { auditDays: 365, syncDays: 90, apply: false });
    expect(dry.applied).toBe(false);
    expect(dry.counts.auditLog).toBeGreaterThanOrEqual(1);
    expect(await prisma.auditLog.count({ where: { action: marker } })).toBe(1);

    // Without a period, audit entries are never touched.
    const noPeriod = await pruneOperationalData(prisma, { apply: true });
    expect(noPeriod.counts.auditLog).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: marker } })).toBe(1);
    expect(
      await prisma.passwordResetToken.findUnique({ where: { id: expiredLink.id } }),
    ).toBeNull();
    expect(
      await prisma.passwordResetToken.findUnique({ where: { id: liveLink.id } }),
    ).not.toBeNull();

    const applied = await pruneOperationalData(prisma, {
      auditDays: 365,
      syncDays: 90,
      apply: true,
    });
    expect(applied.applied).toBe(true);
    expect(await prisma.auditLog.count({ where: { action: marker } })).toBe(0);
    expect(
      await prisma.syncEvent.count({ where: { userId, status: "PROCESSED", receivedAt: ancient } }),
    ).toBe(0);
    // Rejected or unprocessed events are kept for investigation.
    expect(await prisma.syncEvent.count({ where: { userId, status: "RECEIVED" } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { action: "ops.prune" } })).toBeGreaterThan(0);
  });
});

describe("readiness against a real database (M10-02)", () => {
  it("is ready when every shipped migration is applied, and not when one is missing", async () => {
    const shipped = expectedMigrations();
    expect(shipped).not.toBeNull();
    expect(await checkReadiness(prisma, shipped)).toEqual({
      ok: true,
      database: "ok",
      migrations: "ok",
    });
    expect(await checkReadiness(prisma, [...shipped!, "29991231000000_not_applied"])).toEqual({
      ok: false,
      database: "ok",
      migrations: "pending",
      pendingMigrations: 1,
    });
  });
});

describe("deployment environment marker (M11, D-054)", () => {
  it("is not required locally and refuses an unmarked database with accounts", async () => {
    // The shared test database has accounts and no marker, like an unknown database would.
    expect(await markerState(prisma, null)).toBe("not-checked");
    expect(await markerState(prisma, "staging")).toBe("unmarked");
    expect(await guardDatabase(prisma, "staging")).toEqual({
      ok: false,
      reason: "unmarked-with-data",
      marker: null,
    });
    const ready = await checkReadiness(prisma, expectedMigrations(), "staging");
    expect(ready).toMatchObject({ ok: false, databaseEnvironment: "unmarked" });
    expect((await checkReadiness(prisma, expectedMigrations())).ok).toBe(true);
  });
});
