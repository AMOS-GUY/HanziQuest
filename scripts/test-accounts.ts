/**
 * Old e2e test accounts in the LOCAL development database (D-103). Dry run unless --apply.
 *
 *   npm run test-accounts                        # count e2e accounts older than 6 hours
 *   npm run test-accounts -- --apply             # delete them
 *   npm run test-accounts -- --older-than-hours 0 --apply
 *   npm run test-accounts -- --run r1a2b3c4d --apply
 *
 * Only addresses made by the e2e helpers count (`e2e-…-<ms>-<n>@hanziquest.test`). The seeded
 * admin, hand-made dev learners and pilot testers are never selected. Refuses hosted or marked
 * databases. Prints counts only: no addresses, ids or passwords.
 */
import "dotenv/config";
import { createPrismaClient } from "../src/lib/database/client";
import { assertLocalDatabase, purgeTestAccounts } from "../src/features/operations/test-accounts";

function value(name: string) {
  const i = process.argv.indexOf(name);
  return i < 0 ? undefined : process.argv[i + 1];
}

async function main() {
  assertLocalDatabase(process.env.DATABASE_URL);
  const apply = process.argv.includes("--apply");
  const hours = Number(value("--older-than-hours") ?? 6);
  if (!Number.isFinite(hours) || hours < 0) throw new Error("--older-than-hours needs a number");
  const runId = value("--run");
  const prisma = createPrismaClient();
  try {
    const s = await purgeTestAccounts(prisma, {
      apply,
      runId,
      createdBefore: new Date(Date.now() - hours * 3_600_000),
      reason: runId ? `run ${runId}` : `older than ${hours}h (manual)`,
    });
    const range = s.oldest
      ? ` (created ${s.oldest.toISOString().slice(0, 10)} to ${s.newest!.toISOString().slice(0, 10)})`
      : "";
    console.log(
      s.applied
        ? `Deleted ${s.deleted} e2e test accounts${range}.`
        : `Would delete ${s.accounts} e2e test accounts${range}, ${s.withStaffRoles} with staff roles. Dry run: add --apply.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
