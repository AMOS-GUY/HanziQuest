/**
 * End of the D-086 staging pilot (D-087): every pilot account and its learning data is deleted
 * within 30 days after the pilot ends. The owner records the end date (see
 * docs/m20/M20-pilot-privacy-and-retention.md) and runs `npm run staging:ops:pilot-close`.
 *
 * - **Pilot accounts** are the accounts registered with a PILOT_TESTER invite (D-088), found
 *   through that registration history, whatever roles they hold now. Staff accounts, the
 *   seeded staging admin and synthetic `@example.test` accounts are kept.
 * - **Deletion** is the same as "Delete my account": deleting the user cascades to the profile,
 *   attempts and stroke data, progress, XP, review schedules, streaks, devices, sync events,
 *   downloads, disputes and sessions. Audit entries and feedback are unlinked and then expire
 *   on the approved schedule (90 days). The pilot slot ledger keeps no link to the account.
 * - **Each deletion** writes a `pilot.account.delete` audit entry with no personal data.
 * - **Refusals:** any database not marked `staging` (production, unmarked or unknown: D-088),
 *   and an end date in the future.
 * - **Unexpected accounts:** learner accounts that are neither pilot testers nor synthetic
 *   shouldn't exist on staging (D-056). They are counted, never deleted, so the owner can look.
 */
import type { PrismaClient } from "@/generated/prisma/client";
import { recordAudit } from "@/lib/audit";
import { PILOT_TESTER_ACCOUNT_WHERE } from "@/features/invites/pilot-capacity";
import { SYNTHETIC_EMAIL_DOMAIN } from "@/features/invites/invites";
import { readMarker } from "./environment";
import { APPROVED_RETENTION } from "./retention";

const DAY_MS = 86_400_000;

export interface PilotCloseOptions {
  /** The pilot's end date (UTC day), as recorded by the owner. */
  endedOn: Date;
  apply: boolean;
  now?: Date;
}

export class PilotCloseRefused extends Error {}

/** Accounts registered with a pilot tester invite (D-088), whatever roles they hold now. */
export const PILOT_ACCOUNT_WHERE = PILOT_TESTER_ACCOUNT_WHERE;

/**
 * Learner-only accounts that are neither pilot testers nor synthetic: D-056 says there should
 * be none on staging. Reported by the dry run, never deleted.
 */
const UNEXPECTED_ACCOUNT_WHERE = {
  NOT: [
    PILOT_TESTER_ACCOUNT_WHERE,
    { email: { endsWith: SYNTHETIC_EMAIL_DOMAIN } },
    { roles: { some: { role: { key: { not: "LEARNER" as const } } } } },
  ],
};

export function pilotDeletionDeadline(endedOn: Date) {
  return new Date(endedOn.getTime() + APPROVED_RETENTION.pilotAccountDaysAfterEnd * DAY_MS);
}

export async function closePilotAccounts(prisma: PrismaClient, options: PilotCloseOptions) {
  const now = options.now ?? new Date();
  if (Number.isNaN(options.endedOn.getTime())) throw new PilotCloseRefused("Invalid end date.");
  if (options.endedOn.getTime() > now.getTime())
    throw new PilotCloseRefused("The pilot end date is in the future.");
  const marker = await readMarker(prisma);
  if (marker !== "staging")
    throw new PilotCloseRefused(
      marker === "production"
        ? "Refusing to run against a production database."
        : `Refusing: the database is marked "${marker ?? "nothing"}", not "staging". Pilot close runs on the staging database only.`,
    );

  const deadline = pilotDeletionDeadline(options.endedOn);
  const accounts = await prisma.user.findMany({
    where: PILOT_ACCOUNT_WHERE,
    select: { id: true },
    orderBy: { id: "asc" },
  });
  const unexpected = await prisma.user.count({ where: UNEXPECTED_ACCOUNT_WHERE });
  const summary = {
    accounts: accounts.length,
    unexpected,
    deadline,
    overdue: now.getTime() > deadline.getTime(),
  };
  if (!options.apply) return { applied: false, ...summary };

  const endedOn = options.endedOn.toISOString().slice(0, 10);
  for (const { id } of accounts) {
    await prisma.$transaction(async (tx) => {
      // Re-checked inside the transaction. Pilot testers can't hold staff roles (D-088), and
      // a role would not exempt one: the account is found by its registration history.
      const stillPilot = await tx.user.count({ where: { id, ...PILOT_ACCOUNT_WHERE } });
      if (!stillPilot) return;
      await recordAudit(tx, {
        actorId: null,
        action: "pilot.account.delete",
        entityType: "User",
        entityId: id,
        after: { pilotEndedOn: endedOn },
      });
      await tx.user.delete({ where: { id } });
    });
  }
  return { applied: true, ...summary };
}
