import { execFileSync } from "node:child_process";

/**
 * Deletes the accounts this run created (D-103) through `npm run test-accounts`, which refuses
 * hosted or marked databases and only selects e2e addresses. Skipped against an external server
 * (E2E_BASE_URL) and when E2E_KEEP_ACCOUNTS=1, to inspect accounts after a failure. A cleanup
 * problem is reported but doesn't fail the run.
 */
export default function globalTeardown() {
  const runId = process.env.E2E_RUN_ID;
  if (!runId || process.env.E2E_BASE_URL || process.env.E2E_KEEP_ACCOUNTS === "1") return;
  try {
    const out = execFileSync(
      process.execPath,
      [
        "node_modules/tsx/dist/cli.mjs",
        "scripts/test-accounts.ts",
        "--run",
        runId,
        "--older-than-hours",
        "0",
        "--apply",
      ],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    );
    console.log(`[e2e cleanup] ${out.trim()}`);
  } catch (error) {
    const stderr = (error as { stderr?: string }).stderr?.trim();
    console.warn(`[e2e cleanup] skipped: ${stderr || (error as Error).message}`);
  }
}
