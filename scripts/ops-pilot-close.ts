/**
 * Deletes every pilot tester account and its learning data after the D-086 pilot ends
 * (D-087: within 30 days of the end date). Dry run unless --apply is given.
 *   npm run staging:ops:pilot-close -- --ended 2027-01-31            # show what would go
 *   npm run staging:ops:pilot-close -- --ended 2027-01-31 --apply    # delete it
 * The staging:* form reads the direct URL from .env.staging.local, like the other staging
 * scripts; `ops:pilot-close` is the same command for a local rehearsal database.
 * Refuses any database not marked "staging" (production, unmarked or unknown) and a future end
 * date (D-088). Procedure: docs/m20/M20-pilot-privacy-and-retention.md.
 */
import "dotenv/config";
import { createPrismaClient } from "../src/lib/database/client";
import { describeDatabaseUrl } from "../src/lib/database/locality";
import { closePilotAccounts, PilotCloseRefused } from "../src/features/operations/pilot";

function endDate() {
  const i = process.argv.indexOf("--ended");
  const value = i >= 0 ? process.argv[i + 1] : undefined;
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw new PilotCloseRefused("Give the pilot end date: --ended YYYY-MM-DD");
  return new Date(`${value}T00:00:00Z`);
}

async function main() {
  const apply = process.argv.includes("--apply");
  const endedOn = endDate();
  const source = process.env.MIGRATE_DATABASE_URL ? "MIGRATE_DATABASE_URL" : "DATABASE_URL";
  const url = process.env[source];
  console.log(`Target (${source}): ${describeDatabaseUrl(url)}`);
  const prisma = createPrismaClient(url);
  try {
    const result = await closePilotAccounts(prisma, { endedOn, apply });
    const deadline = result.deadline.toISOString().slice(0, 10);
    console.log(
      `${result.applied ? "Deleted" : "Would delete (dry run; add --apply)"}: ` +
        `${result.accounts} pilot account(s). Deadline: ${deadline}` +
        (result.overdue ? " (PASSED: delete now and record the delay)." : "."),
    );
    if (result.unexpected > 0)
      console.warn(
        `WARNING: ${result.unexpected} learner account(s) are neither pilot testers nor synthetic ` +
          "(@example.test). D-056 says there should be none. They are NOT deleted: check them.",
      );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
