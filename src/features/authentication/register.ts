import type { PrismaClient } from "@/generated/prisma/client";
import { Prisma } from "@/generated/prisma/client";
import { hashPassword } from "@/lib/auth/password";
import { recordAudit } from "@/lib/audit";
import { registerFormSchema } from "@/lib/validation/auth";
import { LEGAL_VERSION } from "@/features/legal/version";
import { MINIMUM_AGE } from "@/features/legal/age";
import {
  invitePurposeForCode,
  isSyntheticEmail,
  purposeAllowed,
  redeemInvite,
} from "@/features/invites/invites";
import { lockPilotCapacity, PILOT_TESTER_LIMIT } from "@/features/invites/pilot-capacity";
import {
  deploymentEnvironment,
  type DeploymentEnvironment,
} from "@/features/operations/environment";

export type RegisterResult =
  | { ok: true; userId: string; email: string }
  | { ok: false; error: "invalid"; fieldErrors: Record<string, string[]> }
  | { ok: false; error: "email_taken" }
  | { ok: false; error: "invite_invalid" }
  | { ok: false; error: "pilot_full" }
  | { ok: false; error: "synthetic_email_required" };

class RegistrationRejected extends Error {
  constructor(readonly reason: "invite_invalid" | "pilot_full" | "synthetic_email_required") {
    super(reason);
  }
}

/**
 * Creates a learner account: user, profile and LEARNER role, atomically.
 * Business rule lives here (not in the route/action) so it can be tested directly.
 *
 * - **Age and terms (D-087, D-088):** both must be confirmed, here, for every caller. The
 *   account records when, the terms version and the minimum age confirmed.
 * - **Invites:** on staging an invite is always required. A SYNTHETIC invite needs an
 *   `@example.test` email (D-056). A PILOT_TESTER invite takes one of the lifetime pilot slots
 *   (D-088), re-checked here under the pilot capacity lock; a failed sign-up rolls back and
 *   uses nothing.
 */
export async function registerUser(
  prisma: PrismaClient,
  input: unknown,
  context: {
    ip?: string | null;
    userAgent?: string | null;
    requireInvite?: boolean;
    /** Defaults to APP_ENV. */
    environment?: DeploymentEnvironment | null;
    now?: Date;
  } = {},
): Promise<RegisterResult> {
  const parsed = registerFormSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "form");
      (fieldErrors[key] ??= []).push(issue.message);
    }
    return { ok: false, error: "invalid", fieldErrors };
  }
  const { email, password, displayName, inviteCode } = parsed.data;
  const environment =
    context.environment === undefined ? deploymentEnvironment() : context.environment;
  // Staging is invite-only whatever the caller says (D-056, D-086).
  const requireInvite = context.requireInvite || environment === "staging";
  if (requireInvite && !inviteCode) return { ok: false, error: "invite_invalid" };

  const passwordHash = await hashPassword(password);
  const now = context.now ?? new Date();
  try {
    const user = await prisma.$transaction(async (tx) => {
      const learnerRole = await tx.role.findUnique({ where: { key: "LEARNER" } });
      if (!learnerRole) throw new Error("LEARNER role missing — run the database seed");
      let invite: Awaited<ReturnType<typeof redeemInvite>> = null;
      if (requireInvite) {
        // Pilot redemptions are serialised before the code is consumed (D-088).
        if ((await invitePurposeForCode(tx, inviteCode!)) === "PILOT_TESTER")
          await lockPilotCapacity(tx);
        // Consumed in the same transaction: a failed sign-up doesn't use up the invite.
        invite = await redeemInvite(tx, inviteCode!, now);
        if (!invite || !purposeAllowed(invite.purpose, environment))
          throw new RegistrationRejected("invite_invalid");
        if (invite.purpose === "SYNTHETIC" && !isSyntheticEmail(email))
          throw new RegistrationRejected("synthetic_email_required");
        if (invite.purpose === "PILOT_TESTER") {
          const registered = await tx.pilotTesterRegistration.count();
          if (registered >= PILOT_TESTER_LIMIT) throw new RegistrationRejected("pilot_full");
          await tx.pilotTesterRegistration.create({
            data: { inviteId: invite.id, registeredAt: now },
          });
        }
      }
      const created = await tx.user.create({
        data: {
          email,
          inviteId: invite?.id ?? null,
          name: displayName,
          passwordHash,
          profile: {
            create: {
              displayName,
              termsAcceptedAt: now,
              termsVersion: LEGAL_VERSION,
              ageConfirmedAt: now,
              ageConfirmedMinimum: MINIMUM_AGE,
            },
          },
          roles: { create: { roleId: learnerRole.id } },
          streak: { create: {} },
        },
      });
      await recordAudit(tx, {
        actorId: created.id,
        action: "user.register",
        entityType: "User",
        entityId: created.id,
        after: invite ? { inviteId: invite.id, purpose: invite.purpose } : undefined,
        ipAddress: context.ip,
        userAgent: context.userAgent,
      });
      return created;
    });
    return { ok: true, userId: user.id, email: user.email };
  } catch (error) {
    if (error instanceof RegistrationRejected) return { ok: false, error: error.reason };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { ok: false, error: "email_taken" };
    }
    throw error;
  }
}
