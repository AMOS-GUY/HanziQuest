/**
 * Retention of operational data (M9). The periods are the owner's decision. The approved
 * schedule (D-087) is `APPROVED_RETENTION`; the hosted app applies it automatically
 * (`retention-job.ts`), and `npm run ops:prune` can run it by hand. Without `--apply` the script
 * is a dry run.
 *
 * - Audit log entries older than `auditDays` (they contain IP addresses and user agents).
 * - Feedback older than `feedbackDays`, whatever its status (it outlives account deletion,
 *   unlinked, until then).
 * - Processed offline sync events older than `syncDays` (their payloads duplicate attempts,
 *   which are kept; rejected and unprocessed events are kept for investigation).
 * - Expired rate-limit buckets and expired or used password reset links (always safe).
 * An applied prune writes its own audit entry with the counts.
 */
import type { PrismaClient } from "@/generated/prisma/client";
import { recordAudit } from "@/lib/audit";

export interface RetentionOptions {
  auditDays?: number;
  syncDays?: number;
  feedbackDays?: number;
  apply: boolean;
  now?: Date;
  /** Write the `ops.prune` audit entry only when something was deleted (the daily job). */
  auditOnlyWhenDeleted?: boolean;
}

export const MIN_AUDIT_DAYS = 30;
export const MIN_SYNC_DAYS = 7;
export const MIN_FEEDBACK_DAYS = 30;

/**
 * The owner-approved retention schedule for the D-086 staging pilot (D-087, 2026-12-03).
 * Change it only with a new owner decision, and update the privacy notice with it.
 * - Audit records and feedback: 90 days (automatic, `retention-job.ts`).
 * - Pilot accounts and their learning data: deleted within 30 days after the pilot ends
 *   (`npm run ops:pilot-close`, `pilot.ts`).
 * - Encrypted backups: 30 days (artifact retention in `.github/workflows/backup.yml`).
 * - Expired rate-limit records: removed automatically (`lib/security/rate-limit.ts`, and here).
 * Processed sync events aren't in the schedule: they're learning data, deleted with the account.
 */
export const APPROVED_RETENTION = {
  auditDays: 90,
  feedbackDays: 90,
  pilotAccountDaysAfterEnd: 30,
  backupDays: 30,
} as const;

export async function pruneOperationalData(prisma: PrismaClient, options: RetentionOptions) {
  const now = options.now ?? new Date();
  if (options.auditDays !== undefined && options.auditDays < MIN_AUDIT_DAYS)
    throw new Error(`auditDays must be at least ${MIN_AUDIT_DAYS}`);
  if (options.syncDays !== undefined && options.syncDays < MIN_SYNC_DAYS)
    throw new Error(`syncDays must be at least ${MIN_SYNC_DAYS}`);
  if (options.feedbackDays !== undefined && options.feedbackDays < MIN_FEEDBACK_DAYS)
    throw new Error(`feedbackDays must be at least ${MIN_FEEDBACK_DAYS}`);
  const before = (days: number) => new Date(now.getTime() - days * 86_400_000);

  const auditWhere =
    options.auditDays !== undefined ? { createdAt: { lt: before(options.auditDays) } } : null;
  const syncWhere =
    options.syncDays !== undefined
      ? {
          status: { in: ["PROCESSED" as const, "DUPLICATE" as const] },
          receivedAt: { lt: before(options.syncDays) },
        }
      : null;
  const feedbackWhere =
    options.feedbackDays !== undefined ? { createdAt: { lt: before(options.feedbackDays) } } : null;
  const bucketWhere = { resetAt: { lt: now } };
  const resetWhere = { OR: [{ expiresAt: { lt: now } }, { usedAt: { not: null } }] };

  const counts = {
    auditLog: auditWhere ? await prisma.auditLog.count({ where: auditWhere }) : 0,
    syncEvents: syncWhere ? await prisma.syncEvent.count({ where: syncWhere }) : 0,
    feedback: feedbackWhere ? await prisma.feedback.count({ where: feedbackWhere }) : 0,
    rateLimitBuckets: await prisma.rateLimitBucket.count({ where: bucketWhere }),
    passwordResetLinks: await prisma.passwordResetToken.count({ where: resetWhere }),
  };
  if (!options.apply) return { applied: false, counts };

  await prisma.$transaction(async (tx) => {
    if (auditWhere) await tx.auditLog.deleteMany({ where: auditWhere });
    if (syncWhere) await tx.syncEvent.deleteMany({ where: syncWhere });
    if (feedbackWhere) await tx.feedback.deleteMany({ where: feedbackWhere });
    await tx.rateLimitBucket.deleteMany({ where: bucketWhere });
    await tx.passwordResetToken.deleteMany({ where: resetWhere });
    const deleted = Object.values(counts).some((n) => n > 0);
    if (deleted || !options.auditOnlyWhenDeleted)
      await recordAudit(tx, {
        actorId: null,
        action: "ops.prune",
        entityType: "System",
        after: {
          ...counts,
          auditDays: options.auditDays ?? null,
          syncDays: options.syncDays ?? null,
          feedbackDays: options.feedbackDays ?? null,
        },
      });
  });
  return { applied: true, counts };
}

/** Applies the approved schedule's automatic parts: audit records and feedback (90 days). */
export function applyApprovedRetention(prisma: PrismaClient, now = new Date()) {
  return pruneOperationalData(prisma, {
    auditDays: APPROVED_RETENTION.auditDays,
    feedbackDays: APPROVED_RETENTION.feedbackDays,
    apply: true,
    now,
    auditOnlyWhenDeleted: true,
  });
}
