/**
 * Invite-only beta registration (M9, D-041).
 *
 * - REGISTRATION_MODE=invite (the default in production) requires a valid invite code to sign
 *   up; "open" lets anyone register (the default in development and test).
 * - Only a SHA-256 hash of each code is stored. The code is shown once, when it is created.
 * - Redemption is atomic: a guarded UPDATE inside the registration transaction, so a code can't
 *   be used more often than allowed even under concurrent sign-ups, and a failed sign-up (for
 *   example an email already in use) doesn't consume it.
 */
import { createHash, randomInt } from "node:crypto";
import { z } from "zod";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { recordAudit } from "@/lib/audit";
import { DomainError, type Actor } from "@/features/administration/services";
import {
  deploymentEnvironment,
  type DeploymentEnvironment,
} from "@/features/operations/environment";
import {
  lockPilotCapacity,
  pilotCapacity,
  PILOT_INVITE_MAX_DAYS,
  PILOT_INVITE_MIN_DAYS,
  PILOT_TESTER_LIMIT,
} from "./pilot-capacity";

export type RegistrationMode = "open" | "invite";

export function registrationMode(
  env: Record<string, string | undefined> = process.env,
): RegistrationMode {
  const mode = env.REGISTRATION_MODE?.trim().toLowerCase();
  if (mode === "open" || mode === "invite") return mode;
  return env.NODE_ENV === "production" ? "invite" : "open";
}

/** Crockford base32 without look-alikes (no I, L, O, U). */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** The random part of a code (HQ-XXXXX-XXXXX). */
const BODY_LENGTH = 10;

/**
 * Upper case, separators dropped, and the "HQ" prefix removed, but only when it is a prefix:
 * a code typed without "HQ-" whose random part itself starts with "HQ" (HQ-HQ7K2-9ABCD typed as
 * HQ7K2-9ABCD) must keep those letters, or it would never match (I-1).
 */
export function normaliseCode(code: string) {
  const compact = code.toUpperCase().replace(/[^0-9A-Z]/g, "");
  return compact.length > BODY_LENGTH && compact.startsWith("HQ") ? compact.slice(2) : compact;
}

export function hashCode(code: string) {
  return createHash("sha256")
    .update(`hanziquest-invite:${normaliseCode(code)}`)
    .digest("hex");
}

/** HQ-XXXXX-XXXXX: 50 bits of randomness from a cryptographic source. */
export function generateCode() {
  const chars = Array.from({ length: BODY_LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]);
  return `HQ-${chars.slice(0, 5).join("")}-${chars.slice(5).join("")}`;
}

export const INVITE_PURPOSES = ["GENERAL", "SYNTHETIC", "PILOT_TESTER"] as const;
export type InvitePurpose = (typeof INVITE_PURPOSES)[number];

/** D-056: synthetic staging accounts use this domain only. */
export const SYNTHETIC_EMAIL_DOMAIN = "@example.test";

export function isSyntheticEmail(email: string) {
  return email.trim().toLowerCase().endsWith(SYNTHETIC_EMAIL_DOMAIN);
}

export const inviteInput = z
  .object({
    label: z.string().trim().min(2, "Say who or what it is for").max(80),
    purpose: z.enum(INVITE_PURPOSES).default("GENERAL"),
    maxUses: z.coerce.number().int().min(1).max(500).default(1),
    expiresInDays: z.coerce.number().int().min(1).max(180).default(30),
  })
  .superRefine((input, ctx) => {
    if (input.purpose !== "PILOT_TESTER") return;
    // D-086: pilot invites are single-use and expire within one to seven days.
    if (input.maxUses !== 1)
      ctx.addIssue({
        code: "custom",
        path: ["maxUses"],
        message: "A pilot tester invite can be used once only",
      });
    if (input.expiresInDays < PILOT_INVITE_MIN_DAYS || input.expiresInDays > PILOT_INVITE_MAX_DAYS)
      ctx.addIssue({
        code: "custom",
        path: ["expiresInDays"],
        message: `A pilot tester invite must expire within ${PILOT_INVITE_MIN_DAYS}-${PILOT_INVITE_MAX_DAYS} days`,
      });
  });

/**
 * Which invite purposes a deployment accepts (D-088). Staging takes only SYNTHETIC (D-056) and
 * PILOT_TESTER (D-086). The pilot is staging-only, so production refuses PILOT_TESTER.
 */
export function purposeAllowed(purpose: InvitePurpose, environment: DeploymentEnvironment | null) {
  if (environment === "staging") return purpose !== "GENERAL";
  if (environment === "production") return purpose !== "PILOT_TESTER";
  return true;
}

export async function createInvite(
  prisma: PrismaClient,
  actor: Actor,
  raw: unknown,
  now: Date = new Date(),
  options: { environment?: DeploymentEnvironment | null } = {},
) {
  const input = inviteInput.parse(raw);
  const environment =
    options.environment === undefined ? deploymentEnvironment() : options.environment;
  if (!purposeAllowed(input.purpose, environment))
    throw new DomainError(
      "forbidden",
      input.purpose === "GENERAL"
        ? "Staging accepts synthetic and pilot tester invites only."
        : "Pilot tester invites are for the staging pilot only.",
    );
  const code = generateCode();
  const invite = await prisma.$transaction(async (tx) => {
    if (input.purpose === "PILOT_TESTER") {
      // D-088: registered testers plus open pilot invites may never exceed the limit.
      await lockPilotCapacity(tx);
      const capacity = await pilotCapacity(tx, now);
      if (capacity.available < 1)
        throw new DomainError(
          "conflict",
          `The pilot is limited to ${PILOT_TESTER_LIMIT} testers: ${capacity.registered} registered and ${capacity.reserved} invited. Revoke an unused invite, or wait for it to expire. Replacing a tester needs the owner's approval.`,
        );
    }
    const created = await tx.betaInvite.create({
      data: {
        codeHash: hashCode(code),
        label: input.label,
        purpose: input.purpose,
        maxUses: input.maxUses,
        expiresAt: new Date(now.getTime() + input.expiresInDays * 86_400_000),
        createdById: actor.id,
      },
    });
    await recordAudit(tx, {
      actorId: actor.id,
      action: "invite.create",
      entityType: "BetaInvite",
      entityId: created.id,
      after: {
        label: input.label,
        purpose: input.purpose,
        maxUses: input.maxUses,
        expiresAt: created.expiresAt?.toISOString() ?? null,
      },
      ipAddress: actor.ip,
      userAgent: actor.userAgent,
    });
    return created;
  });
  return { invite, code };
}

export async function revokeInvite(prisma: PrismaClient, actor: Actor, id: string) {
  return prisma.$transaction(async (tx) => {
    const invite = await tx.betaInvite.findUnique({ where: { id } });
    if (!invite) throw new DomainError("not_found", "Invite not found.");
    if (invite.revokedAt) return invite;
    const updated = await tx.betaInvite.update({ where: { id }, data: { revokedAt: new Date() } });
    await recordAudit(tx, {
      actorId: actor.id,
      action: "invite.revoke",
      entityType: "BetaInvite",
      entityId: id,
      before: { uses: invite.uses },
      ipAddress: actor.ip,
      userAgent: actor.userAgent,
    });
    return updated;
  });
}

/** The purpose of the invite a code belongs to, or null when there is none. Purposes never change. */
export async function invitePurposeForCode(
  tx: Prisma.TransactionClient,
  code: string,
): Promise<InvitePurpose | null> {
  if (normaliseCode(code).length !== 10) return null;
  const invite = await tx.betaInvite.findUnique({
    where: { codeHash: hashCode(code) },
    select: { purpose: true },
  });
  return invite?.purpose ?? null;
}

/**
 * Consumes one use of a code inside the caller's transaction. Returns the invite, or null
 * when the code is unknown, revoked, expired or used up.
 */
export async function redeemInvite(
  tx: Prisma.TransactionClient,
  code: string,
  now: Date = new Date(),
): Promise<{ id: string; purpose: InvitePurpose } | null> {
  if (normaliseCode(code).length !== 10) return null;
  const rows = await tx.$queryRaw<{ id: string; purpose: InvitePurpose }[]>`
    UPDATE "BetaInvite" SET "uses" = "uses" + 1
    WHERE "codeHash" = ${hashCode(code)}
      AND "revokedAt" IS NULL
      AND ("expiresAt" IS NULL OR "expiresAt" > ${now})
      AND "uses" < "maxUses"
    RETURNING "id", "purpose"::text AS "purpose"`;
  return rows[0] ?? null;
}

export function inviteStatus(
  invite: { uses: number; maxUses: number; expiresAt: Date | null; revokedAt: Date | null },
  now: Date = new Date(),
) {
  if (invite.revokedAt) return "revoked" as const;
  if (invite.expiresAt && invite.expiresAt <= now) return "expired" as const;
  if (invite.uses >= invite.maxUses) return "used up" as const;
  return "active" as const;
}
