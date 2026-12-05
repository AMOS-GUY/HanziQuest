/**
 * Offline review rounds (D-104): a round downloaded online carries its review session, the
 * attempts sync later through the outbox, and the schedule ends up exactly as if the same
 * attempts had been made online at the same times. Replay is by `occurredAt` (mastery.ts), so
 * late, duplicated or out-of-order uploads, and two devices, converge on the same schedule.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { registerUser } from "@/features/authentication/register";
import { importCurriculumContent } from "@/features/curriculum/import-content";
import { validateCurriculumContent } from "@/features/curriculum/validate-content";
import { loadStrokeData } from "@/features/curriculum/stroke-data";
import { submitAttempt } from "@/features/exercises/attempts";
import { getDueReviews, startReviewSession } from "@/features/learning/sessions";
import { processSyncBatch } from "@/features/offline/sync-service";
import { fromMakeMeAHanzi } from "@/features/handwriting/reference";
import { toInk } from "../support/handwriting-fixtures";
import { ensureRoles, testPrisma, uniqueEmail } from "./helpers";

const prisma = testPrisma();
const RUN = `${Date.now()}`;
const DAY = 86_400_000;
const MIN = 60_000;

let exerciseId: string;

function ink(hanzi: string, seed = 3) {
  return toInk(fromMakeMeAHanzi(hanzi, loadStrokeData(hanzi)!.medians).medians, { seed });
}

async function learner() {
  const r = await registerUser(prisma, {
    acceptTerms: true,
    confirmAge: true,
    displayName: "R",
    email: uniqueEmail("offline-review"),
    password: "password-1234",
  });
  if (!r.ok) throw new Error("setup");
  await prisma.profile.update({
    where: { userId: r.userId },
    data: { timezone: "UTC", onboardingCompletedAt: new Date() },
  });
  return r.userId;
}

/** A learner who wrote 你 three days before `base`, so it is due for review at `base`. */
async function learnerWithDueReview(base: number) {
  const user = await learner();
  await submitAttempt(prisma, user, attempt(base - 3 * DAY), { now: new Date(base - 3 * DAY) });
  return user;
}

function attempt(at: number, extra: Record<string, unknown> = {}) {
  return {
    clientEventId: randomUUID(),
    exerciseId,
    occurredAt: new Date(at).toISOString(),
    kind: "writing" as const,
    drawings: [ink("你")],
    ...extra,
  };
}

/** The same attempt as an outbox event, as the device uploads it. */
function event(sessionId: string, at: number) {
  const { clientEventId, ...payload } = attempt(at, { sessionId });
  return {
    id: clientEventId,
    type: "attempt" as const,
    clientCreatedAt: new Date(at).toISOString(),
    payload,
  };
}

async function schedule(userId: string) {
  const s = await prisma.reviewSchedule.findFirstOrThrow({
    where: { userId },
    select: { dueAt: true, intervalDays: true, repetitions: true, lapses: true, easeFactor: true },
  });
  return s;
}

async function xp(userId: string) {
  const r = await prisma.xPTransaction.aggregate({ where: { userId }, _sum: { amount: true } });
  return r._sum.amount ?? 0;
}

beforeAll(async () => {
  await ensureRoles(prisma);
  const content = validateCurriculumContent(
    {
      curriculum: {
        slug: `offline-review-${RUN}`,
        name: "Offline review IT",
        framework: "CUSTOM",
        version: `offline-review-${RUN}`,
        source: "integration test",
        licenseStatus: "ORIGINAL",
        verification: "PROVISIONAL",
      },
      level: { level: 1, name: "L1" },
      characters: { 你: { pinyin: "nǐ", meaning: "you" } },
      units: [
        {
          slug: "u1",
          title: "U1",
          lessons: [
            {
              slug: "l1",
              title: "L1",
              words: [{ simplified: "你", pinyin: "nǐ", meaning: "you" }],
            },
          ],
        },
      ],
    },
    loadStrokeData,
  );
  expect(content.ok).toBe(true);
  const summary = await importCurriculumContent(prisma, content.content!, {
    publishNewLessons: true,
    lookupStrokes: loadStrokeData,
  });
  const row = await prisma.lessonExercise.findFirstOrThrow({
    where: {
      lesson: { unit: { level: { curriculumId: summary.curriculumId } } },
      exercise: { key: "char:你:freehand" },
    },
  });
  exerciseId = row.exerciseId;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("offline review rounds", () => {
  it("synced offline attempts give the same schedule and XP as the same attempts online", async () => {
    const base = Date.now();
    const online = await learnerWithDueReview(base);
    const offline = await learnerWithDueReview(base);
    expect((await getDueReviews(prisma, offline)).map((d) => d.hanzi)).toEqual(["你"]);

    // Online: the learner reviews one minute after `base`.
    const { session: s1 } = await startReviewSession(prisma, online);
    await submitAttempt(prisma, online, attempt(base + MIN, { sessionId: s1.id }), {
      now: new Date(base + MIN),
    });

    // Offline: the round was downloaded (session started online), the review was written a
    // minute later without a connection, and it synced ten minutes after that.
    const { session: s2 } = await startReviewSession(prisma, offline);
    const out = await processSyncBatch(
      prisma,
      offline,
      { deviceId: randomUUID(), events: [event(s2.id, base + MIN)] },
      { now: new Date(base + 11 * MIN) },
    );
    expect(out.results.map((r) => r.status)).toEqual(["processed"]);

    expect(await schedule(offline)).toEqual(await schedule(online));
    expect(await xp(offline)).toBe(await xp(online));
    const stored = await prisma.exerciseAttempt.findFirstOrThrow({
      where: { userId: offline, sessionId: s2.id },
    });
    // The device's time is kept (within the session's bounds), not the upload time.
    expect(stored.occurredAt.getTime()).toBe(base + MIN);
  });

  it("a repeated upload is a duplicate and changes nothing", async () => {
    const base = Date.now();
    const user = await learnerWithDueReview(base);
    const { session } = await startReviewSession(prisma, user);
    const batch = { deviceId: randomUUID(), events: [event(session.id, base + MIN)] };
    await processSyncBatch(prisma, user, batch, { now: new Date(base + 5 * MIN) });
    const [before, xpBefore] = [await schedule(user), await xp(user)];

    // The response was lost; the device sends the same round again, twice in parallel.
    const again = await Promise.all([
      processSyncBatch(prisma, user, batch, { now: new Date(base + 9 * MIN) }),
      processSyncBatch(prisma, user, batch, { now: new Date(base + 9 * MIN) }),
    ]);
    for (const r of again) expect(r.results.map((x) => x.status)).toEqual(["duplicate"]);
    expect(await schedule(user)).toEqual(before);
    expect(await xp(user)).toBe(xpBefore);
    expect(
      await prisma.exerciseAttempt.count({ where: { userId: user, sessionId: session.id } }),
    ).toBe(1);
  });

  it("two devices syncing out of order end where an in-order online run ends", async () => {
    const base = Date.now();
    const twoDevices = await learnerWithDueReview(base);
    const inOrder = await learnerWithDueReview(base);

    // Each device downloaded its own round. The phone reviewed at +1 min, the tablet at +2 h.
    const { session: phone } = await startReviewSession(prisma, twoDevices);
    const { session: tablet } = await startReviewSession(prisma, twoDevices);
    // The tablet comes online first; the phone's earlier review arrives a day later.
    await processSyncBatch(
      prisma,
      twoDevices,
      { deviceId: randomUUID(), events: [event(tablet.id, base + 120 * MIN)] },
      { now: new Date(base + 3 * 60 * MIN) },
    );
    await processSyncBatch(
      prisma,
      twoDevices,
      { deviceId: randomUUID(), events: [event(phone.id, base + MIN)] },
      { now: new Date(base + DAY) },
    );

    const { session } = await startReviewSession(prisma, inOrder);
    await submitAttempt(prisma, inOrder, attempt(base + MIN, { sessionId: session.id }), {
      now: new Date(base + MIN),
    });
    await submitAttempt(prisma, inOrder, attempt(base + 120 * MIN, { sessionId: session.id }), {
      now: new Date(base + 120 * MIN),
    });
    expect(await schedule(twoDevices)).toEqual(await schedule(inOrder));
  });

  it("refuses an attempt timed before the round was downloaded, leaving the schedule alone", async () => {
    const base = Date.now();
    const user = await learnerWithDueReview(base);
    const before = await schedule(user);
    const { session } = await startReviewSession(prisma, user);
    const out = await processSyncBatch(
      prisma,
      user,
      {
        deviceId: randomUUID(),
        events: [event(session.id, session.startedAt.getTime() - 60 * MIN)],
      },
      { now: new Date(base + 10 * MIN) },
    );
    expect(out.results[0]).toMatchObject({ status: "rejected" });
    expect(await schedule(user)).toEqual(before);
    // A rejected event stays rejected: uploading it again doesn't apply it.
    const again = await processSyncBatch(
      prisma,
      user,
      {
        deviceId: randomUUID(),
        events: [event(session.id, 0)].map((e) => ({ ...e, id: out.results[0]!.id })),
      },
      { now: new Date(base + 20 * MIN) },
    );
    expect(again.results[0]!.status).toBe("rejected");
    expect(await schedule(user)).toEqual(before);
  });

  it("refuses a round that was already finished online", async () => {
    const base = Date.now();
    const user = await learnerWithDueReview(base);
    const { session } = await startReviewSession(prisma, user);
    await prisma.learningSession.update({
      where: { id: session.id },
      data: { completedAt: new Date() },
    });
    const out = await processSyncBatch(
      prisma,
      user,
      { deviceId: randomUUID(), events: [event(session.id, base + MIN)] },
      { now: new Date(base + 5 * MIN) },
    );
    expect(out.results[0]).toMatchObject({ status: "rejected" });
  });
});
