/**
 * How `npm run ci:local` turns a run into a message and an exit code. Pure, so it is unit-tested
 * (tests/unit/local-ci-outcome.test.ts).
 *
 * Found in the integration pass (2026-11-28): with the local database down, `pg` threw an
 * AggregateError whose `message` is empty. The runner used the message as the failure flag, so
 * it printed an empty "✗", ran no step, and still exited 0, which looks like a pass.
 */

export interface StepOutcome {
  status: string;
  advisory?: boolean;
}

/** A useful one-line description of any thrown value, never empty. */
export function describeError(error: unknown): string {
  if (error instanceof Error) {
    const parts: string[] = [];
    if (error.message) parts.push(error.message);
    const code = (error as { code?: unknown }).code;
    if (typeof code === "string" && !error.message.includes(code)) parts.push(code);
    const inner = (error as { errors?: unknown }).errors;
    if (Array.isArray(inner))
      for (const e of inner) if (e instanceof Error && e.message) parts.push(e.message);
    if (code === "ECONNREFUSED")
      parts.push("is the local PostgreSQL running? Start it with `npm run db:local`");
    return parts.length > 0 ? [...new Set(parts)].join("; ") : error.name || "Unknown error";
  }
  const text = String(error);
  return text.trim() ? text : "Unknown error";
}

/**
 * 1 when the run must not count as a pass: a runner error (whatever its message), a required
 * step that failed, or no step at all.
 */
export function runExitCode(results: readonly StepOutcome[], fatal: string | undefined): 0 | 1 {
  if (fatal !== undefined) return 1;
  if (results.length === 0) return 1;
  return results.some((r) => r.status === "FAIL" && !r.advisory) ? 1 : 0;
}
