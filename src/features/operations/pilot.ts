/**
 * End of the D-086 staging pilot (D-087): every pilot account and its learning data is deleted
 * within 30 days after the pilot ends. The owner records the end date (see
 * docs/m20/M20-pilot-privacy-and-retention.md) and runs `npm run ops:pilot-close`.
 *
 * - **Pilot accounts** are accounts whose only role is LEARNER (or none). Staff accounts, such as
 *   the seeded staging admin, are kept.
 * - **Deletion** is the same as "Delete my account": deleting the user cascades to the profile,
 *   attempts and stroke data, progress, XP, review schedules, streaks, devices, sync events,
 *   downloads, disputes and sessions. Audit entries and feedback are unlinked and then expire
 *   on the approved schedule (90 days).
 * - **Each deletion** writes a `pilot.account.delete` audit entry with no personal data.
 * - **Refusals:** production (the pilot is staging-only), and an end date in the future.
 */
import type { PrismaClient } from "@/generated/prisma/client";
import { recordAudit } from "@/lib/audit";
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

/** Accounts with no role other than LEARNER. */
export const PILOT_ACCOUNT_WHERE = {
  roles: { none: { role: { key: { not: "LEARNER" as const } } } },
};

export function pilotDeletionDeadline(endedOn: Date) {
  return new Date(endedOn.getTime() + APPROVED_RETENTION.pilotAccountDaysAfterEnd * DAY_MS);
}

export async function closePilotAccounts(prisma: PrismaClient, options: PilotCloseOptions) {
  const now = options.now ?? new Date();
  if (Number.isNaN(options.endedOn.getTime())) throw new PilotCloseRefused("Invalid end date.");
  if (options.endedOn.getTime() > now.getTime())
    throw new PilotCloseRefused("The pilot end date is in the future.");
  if ((await readMarker(prisma)) === "production")
    throw new PilotCloseRefused("Refusing to run against a production database.");

  const deadline = pilotDeletionDeadline(options.endedOn);
  const accounts = await prisma.user.findMany({
    where: PILOT_ACCOUNT_WHERE,
    select: { id: true },
    orderBy: { id: "asc" },
  });
  const summary = {
    accounts: accounts.length,
    deadline,
    overdue: now.getTime() > deadline.getTime(),
  };
  if (!options.apply) return { applied: false, ...summary };

  const endedOn = options.endedOn.toISOString().slice(0, 10);
  for (const { id } of accounts) {
    await prisma.$transaction(async (tx) => {
      // Re-checked inside the transaction: a role granted meanwhile keeps the account.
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
