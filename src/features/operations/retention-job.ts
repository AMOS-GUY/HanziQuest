/**
 * Applies the approved retention schedule automatically in hosted deployments (D-087): audit
 * records and feedback older than 90 days are deleted shortly after each start, then once a day
 * while the server runs. A free-tier service that sleeps catches up when it next starts.
 *
 * It runs only when APP_ENV names a deployment (staging or production), and only against a
 * database that is ready for this deployment: the right `DeploymentMarker`, migrations applied
 * and no pending restore gate. So it never prunes a restored or mismatched database. Local
 * development and tests never run it (no APP_ENV).
 */
import type { PrismaClient } from "@/generated/prisma/client";
import { deploymentEnvironment } from "./environment";
import { checkReadiness, expectedMigrations } from "./health";
import { applyApprovedRetention } from "./retention";

export const RETENTION_FIRST_RUN_MS = 60_000;
export const RETENTION_INTERVAL_MS = 24 * 60 * 60 * 1000;

export type RetentionRunResult =
  | { ran: false; reason: "no-deployment" | "not-ready" }
  | { ran: true; counts: Awaited<ReturnType<typeof applyApprovedRetention>>["counts"] };

/** One run: checks the deployment and the database, then applies the schedule. */
export async function runRetentionOnce(
  prisma: PrismaClient,
  options: {
    env?: Record<string, string | undefined>;
    now?: Date;
    expected?: readonly string[] | null;
  } = {},
): Promise<RetentionRunResult> {
  const environment = deploymentEnvironment(options.env);
  if (!environment) return { ran: false, reason: "no-deployment" };
  const expected = options.expected === undefined ? expectedMigrations() : options.expected;
  const readiness = await checkReadiness(prisma, expected, environment);
  if (!readiness.ok) return { ran: false, reason: "not-ready" };
  const result = await applyApprovedRetention(prisma, options.now);
  return { ran: true, counts: result.counts };
}

let started = false;

/** Starts the schedule once per process. Errors are logged and retried at the next run. */
export function startRetentionJob(getPrisma: () => Promise<PrismaClient>) {
  if (started || !deploymentEnvironment()) return;
  started = true;
  const run = async () => {
    try {
      const result = await runRetentionOnce(await getPrisma());
      if (result.ran) console.log(`[retention] applied: ${JSON.stringify(result.counts)}`);
      else console.warn(`[retention] skipped: ${result.reason}`);
    } catch (error) {
      console.error("[retention] failed", error instanceof Error ? error.message : error);
    }
  };
  setTimeout(run, RETENTION_FIRST_RUN_MS).unref();
  setInterval(run, RETENTION_INTERVAL_MS).unref();
}
