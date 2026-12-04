/**
 * Applies the approved retention schedule automatically on staging (D-087, D-088): audit
 * records and feedback older than 90 days, and expired rate-limit records, are deleted shortly
 * after each start, then once a day while the server runs. A free-tier service that sleeps
 * catches up when it next starts.
 *
 * - **Staging only (D-088):** it never runs on production, whose retention needs its own owner
 *   decision. Local development and tests never run it (no APP_ENV).
 * - It runs only against a database that is ready for this deployment: the `staging`
 *   `DeploymentMarker`, migrations applied and no pending restore gate. So it never prunes a
 *   restored or mismatched database.
 */
import type { PrismaClient } from "@/generated/prisma/client";
import { deploymentEnvironment } from "./environment";
import { checkReadiness, expectedMigrations } from "./health";
import { applyApprovedRetention } from "./retention";

export const RETENTION_FIRST_RUN_MS = 60_000;
export const RETENTION_INTERVAL_MS = 24 * 60 * 60 * 1000;

export type RetentionRunResult =
  | { ran: false; reason: "no-deployment" | "production" | "not-ready" }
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
  // D-088: the D-087 schedule is never applied automatically to production.
  if (environment !== "staging") return { ran: false, reason: "production" };
  const expected = options.expected === undefined ? expectedMigrations() : options.expected;
  const readiness = await checkReadiness(prisma, expected, environment);
  if (!readiness.ok) return { ran: false, reason: "not-ready" };
  const result = await applyApprovedRetention(prisma, options.now);
  return { ran: true, counts: result.counts };
}

let started = false;

/** Whether this process schedules the job: staging only (D-088). */
export function retentionJobEnabled(env: Record<string, string | undefined> = process.env) {
  return deploymentEnvironment(env) === "staging";
}

/** Starts the schedule once per process, on staging only. Errors are logged and retried. */
export function startRetentionJob(getPrisma: () => Promise<PrismaClient>) {
  if (started) return;
  const environment = deploymentEnvironment();
  if (environment === "production") {
    console.log("[retention] not scheduled: production retention needs an owner decision (D-088)");
    return;
  }
  if (!retentionJobEnabled()) return;
  started = true;
  console.log("[retention] scheduled: D-087 schedule, staging only (D-088)");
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
