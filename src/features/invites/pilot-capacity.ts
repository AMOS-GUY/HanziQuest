/**
 * The D-086 pilot's lifetime limit of two external testers, enforced in code (D-088).
 *
 * - **Registered** testers are counted from `PilotTesterRegistration`, a ledger written in the
 *   registration transaction. It has no link to the User, so deleting a tester's account
 *   never frees the slot. Replacing a tester needs separate owner approval.
 * - **Reserved** slots are PILOT_TESTER invites that can still be redeemed: not revoked, not
 *   expired and not used. An expired or revoked unused invite releases its reservation.
 * - **Creating** a pilot invite needs `registered + reserved < 2`; **redeeming** one re-checks
 *   `registered < 2` inside the registration transaction.
 * - Both take the same transaction-scoped advisory lock, so concurrent requests are
 *   serialised and can never exceed the limit. A failed registration rolls back with its
 *   transaction, so it never uses a slot.
 * - SYNTHETIC and GENERAL invites never count.
 */
import type { Prisma } from "@/generated/prisma/client";

/** D-086: at most two external testers, over the whole pilot. */
export const PILOT_TESTER_LIMIT = 2;
/** D-086: pilot invites are single-use and valid for one to seven days. */
export const PILOT_INVITE_MIN_DAYS = 1;
export const PILOT_INVITE_MAX_DAYS = 7;

/** Serialises every pilot capacity check and change until the transaction ends. */
export async function lockPilotCapacity(tx: Prisma.TransactionClient) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('hanziquest:pilot-tester-capacity'))`;
}

/** Invites that still hold a reservation: PILOT_TESTER, not revoked, not expired, not used. */
export function reservedPilotInviteWhere(now: Date) {
  return {
    purpose: "PILOT_TESTER" as const,
    revokedAt: null,
    uses: 0,
    OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
  };
}

export async function pilotCapacity(tx: Prisma.TransactionClient, now: Date = new Date()) {
  const [registered, reserved] = await Promise.all([
    tx.pilotTesterRegistration.count(),
    tx.betaInvite.count({ where: reservedPilotInviteWhere(now) }),
  ]);
  return {
    limit: PILOT_TESTER_LIMIT,
    registered,
    reserved,
    available: Math.max(0, PILOT_TESTER_LIMIT - registered - reserved),
  };
}

/** Whether an account was registered with a pilot tester invite (D-088: LEARNER only). */
export async function isPilotTesterAccount(tx: Prisma.TransactionClient, userId: string) {
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: { invite: { select: { purpose: true } } },
  });
  return user?.invite?.purpose === "PILOT_TESTER";
}

/** Accounts registered with a pilot tester invite, whatever roles they now hold. */
export const PILOT_TESTER_ACCOUNT_WHERE = { invite: { purpose: "PILOT_TESTER" as const } };
