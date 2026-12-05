/**
 * Disposable end-to-end test accounts (D-103).
 *
 * The e2e suite registers a fresh account per test, with an address from `e2eEmail` in
 * `tests/e2e/helpers.ts`: `e2e-<run>-<label>-<13-digit ms>-<number>@hanziquest.test`. Older runs
 * used the same shape without the run id. Only addresses of exactly that shape count as test
 * accounts; anything else (the seeded admin, hand-made dev learners, pilot testers) is never
 * touched.
 *
 * Deleting a test account removes its learning data through the database's cascades (attempts,
 * mastery, schedules, XP, saved words, checks, sessions, devices, sync events). Rows that
 * deliberately outlive an account keep a cleared user link, exactly as for self-deletion: audit
 * entries, content revisions and reviews, feedback, and handwriting samples (samples are deleted
 * only by participant erasure).
 *
 * Guards, checked on every call:
 *  - the database must carry no deployment marker (never staging or production);
 *  - the caller must confirm the database URL is local (`assertLocalDatabase`);
 *  - an account registered with a pilot-tester invite is never selected;
 *  - each batch re-checks its accounts inside the transaction and writes one audit entry.
 */
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { recordAudit } from "@/lib/audit";
import { describeDatabaseUrl, isLocalDatabaseUrl } from "@/lib/database/locality";
import { readMarker } from "@/features/operations/environment";

/** `e2e-[run-]label-<ms>-<n>@hanziquest.test`; label and run are lowercase letters, digits, '-'. */
export const E2E_EMAIL_PATTERN = /^e2e-[a-z0-9-]{1,80}-\d{13}-\d{1,6}@hanziquest\.test$/;
/** A run id as written into addresses: `r` and 8 hex digits. */
export const E2E_RUN_ID_PATTERN = /^r[0-9a-f]{8}$/;

const BATCH = 100;

export class TestAccountsRefused extends Error {}

export function isE2eTestEmail(email: string): boolean {
  return E2E_EMAIL_PATTERN.test(email);
}

/** Throws unless the URL points at this machine. */
export function assertLocalDatabase(url: string | undefined) {
  if (!isLocalDatabaseUrl(url))
    throw new TestAccountsRefused(
      `Refusing: test accounts are only removed from a local database (got ${describeDatabaseUrl(url)}).`,
    );
}

export interface TestAccountQuery {
  /** Only accounts from this e2e run (`E2E_RUN_ID`). */
  runId?: string;
  /** Only accounts created before this time (keeps a suite that is still running safe). */
  createdBefore?: Date;
}

function where(query: TestAccountQuery): Prisma.UserWhereInput {
  if (query.runId !== undefined && !E2E_RUN_ID_PATTERN.test(query.runId))
    throw new TestAccountsRefused("Invalid run id.");
  return {
    email: {
      startsWith: query.runId ? `e2e-${query.runId}-` : "e2e-",
      endsWith: "@hanziquest.test",
    },
    ...(query.createdBefore ? { createdAt: { lt: query.createdBefore } } : {}),
    // A pilot tester is a real person, whatever their address looks like.
    NOT: { invite: { is: { purpose: "PILOT_TESTER" } } },
  };
}

async function guard(prisma: PrismaClient) {
  const marker = await readMarker(prisma);
  if (marker !== null)
    throw new TestAccountsRefused(
      `Refusing: the database is marked "${marker}". Test accounts are removed only from unmarked local databases.`,
    );
}

/** Test accounts matching the query; the strict address check runs here, not only in SQL. */
export async function findTestAccounts(prisma: PrismaClient, query: TestAccountQuery = {}) {
  await guard(prisma);
  const rows = await prisma.user.findMany({
    where: where(query),
    select: {
      id: true,
      email: true,
      createdAt: true,
      roles: { select: { role: { select: { key: true } } } },
    },
    orderBy: { createdAt: "asc" },
  });
  return rows
    .filter((r) => isE2eTestEmail(r.email))
    .map((r) => ({
      id: r.id,
      createdAt: r.createdAt,
      staff: r.roles.some((x) => x.role.key !== "LEARNER"),
    }));
}

export interface PurgeSummary {
  applied: boolean;
  accounts: number;
  withStaffRoles: number;
  oldest: Date | null;
  newest: Date | null;
  deleted: number;
}

/**
 * Deletes test accounts (dry run unless `apply`). Returns counts only: no addresses or ids, so
 * the output can go to a CI log.
 */
export async function purgeTestAccounts(
  prisma: PrismaClient,
  options: TestAccountQuery & { apply: boolean; reason: string },
): Promise<PurgeSummary> {
  const accounts = await findTestAccounts(prisma, options);
  const summary: PurgeSummary = {
    applied: options.apply,
    accounts: accounts.length,
    withStaffRoles: accounts.filter((a) => a.staff).length,
    oldest: accounts[0]?.createdAt ?? null,
    newest: accounts.at(-1)?.createdAt ?? null,
    deleted: 0,
  };
  if (!options.apply) return summary;

  for (let i = 0; i < accounts.length; i += BATCH) {
    const ids = accounts.slice(i, i + BATCH).map((a) => a.id);
    summary.deleted += await prisma.$transaction(async (tx) => {
      // Re-checked inside the transaction: same rules, current rows.
      const still = await tx.user.findMany({
        where: { id: { in: ids }, ...where(options) },
        select: { id: true, email: true },
      });
      const doomed = still.filter((u) => isE2eTestEmail(u.email)).map((u) => u.id);
      if (doomed.length === 0) return 0;
      await recordAudit(tx, {
        actorId: null,
        action: "test.accounts.delete",
        entityType: "User",
        after: { count: doomed.length, reason: options.reason.slice(0, 80) },
      });
      const { count } = await tx.user.deleteMany({ where: { id: { in: doomed } } });
      return count;
    });
  }
  return summary;
}
