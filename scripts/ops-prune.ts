/**
 * Retention for operational data. Dry run unless --apply is given.
 *   npm run ops:prune -- --approved             # the approved schedule (D-087), dry run
 *   npm run ops:prune -- --approved --apply     # apply it now (the hosted app also does, daily)
 *   npm run ops:prune -- --audit-days 90 --feedback-days 90 --sync-days 30 --apply
 * Other periods need a new owner decision (APPROVED_RETENTION in features/operations/retention.ts).
 * `--approved` refuses a production database: the D-087 schedule is for the staging pilot, and
 * production retention needs its own owner decision (D-088).
 */
import "dotenv/config";
import { createPrismaClient } from "../src/lib/database/client";
import { APPROVED_RETENTION, pruneOperationalData } from "../src/features/operations/retention";
import { readMarker } from "../src/features/operations/environment";

function numberArg(name: string) {
  const i = process.argv.indexOf(name);
  if (i < 0) return undefined;
  const value = Number(process.argv[i + 1]);
  if (!Number.isInteger(value)) throw new Error(`${name} needs a whole number of days`);
  return value;
}

async function main() {
  const apply = process.argv.includes("--apply");
  const prisma = createPrismaClient();
  try {
    const approved = process.argv.includes("--approved");
    if (approved && (await readMarker(prisma)) === "production")
      throw new Error(
        "Refusing --approved on a production database: production retention needs its own owner decision (D-088).",
      );
    const result = await pruneOperationalData(prisma, {
      auditDays: approved ? APPROVED_RETENTION.auditDays : numberArg("--audit-days"),
      feedbackDays: approved ? APPROVED_RETENTION.feedbackDays : numberArg("--feedback-days"),
      syncDays: numberArg("--sync-days"),
      apply,
    });
    console.log(
      `${result.applied ? "Deleted" : "Would delete (dry run; add --apply)"}: ` +
        `${result.counts.auditLog} audit entries, ${result.counts.feedback} feedback messages, ` +
        `${result.counts.syncEvents} processed sync events, ` +
        `${result.counts.rateLimitBuckets} expired rate-limit buckets, ` +
        `${result.counts.passwordResetLinks} expired or used reset links.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
