import { randomBytes } from "node:crypto";

/**
 * Gives this run an id (D-103). `uniqueEmail` writes it into every account address, so the
 * teardown removes exactly this run's accounts, even when another run shares the database.
 * Workers inherit the variable.
 */
export default function globalSetup() {
  process.env.E2E_RUN_ID ??= `r${randomBytes(4).toString("hex")}`;
}
