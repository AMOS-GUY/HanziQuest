import { execSync } from "node:child_process";
import "dotenv/config";
import { Client } from "pg";

/**
 * Gives every integration run a fresh database: drops and recreates the test database, then
 * applies the migrations (`migrate deploy`). Tests still isolate themselves with unique
 * identifiers inside a run, but nothing is left over from earlier runs, so queue-style queries
 * (oldest first, capped) and whole-table analyses see only this run's data (V3 H-a).
 * Refuses to run unless TEST_DATABASE_URL is a local database whose name contains "test".
 */
export function assertDisposableTestDatabase(url: string | undefined): {
  url: string;
  dbName: string;
} {
  if (!url) throw new Error("TEST_DATABASE_URL is not set (see .env.example)");
  const parsed = new URL(url);
  if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(parsed.hostname))
    throw new Error("Refusing: TEST_DATABASE_URL must be a local database (localhost).");
  const dbName = decodeURIComponent(parsed.pathname.slice(1));
  if (!/test/i.test(dbName) || !/^[A-Za-z0-9_]+$/.test(dbName)) {
    throw new Error(
      `Refusing to use "${dbName}": TEST_DATABASE_URL must point to a database whose name contains "test" (letters, digits and _ only)`,
    );
  }
  return { url, dbName };
}

async function recreate(url: string, dbName: string) {
  const admin = new URL(url);
  admin.pathname = "/postgres";
  const client = new Client({ connectionString: admin.toString() });
  await client.connect();
  try {
    // The name is checked above (local, contains "test", identifier characters only).
    await client.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
    await client.query(`CREATE DATABASE "${dbName}" ENCODING 'UTF8' TEMPLATE template0`);
  } finally {
    await client.end();
  }
}

export default async function setup() {
  const { url, dbName } = assertDisposableTestDatabase(process.env.TEST_DATABASE_URL);
  await recreate(url, dbName);
  execSync("npx prisma migrate deploy", {
    stdio: "inherit",
    // prisma.config.ts prefers MIGRATE_DATABASE_URL: override it too, so a staging value in the
    // environment can never be migrated by the test setup (M11).
    env: { ...process.env, DATABASE_URL: url, MIGRATE_DATABASE_URL: url },
  });
}
