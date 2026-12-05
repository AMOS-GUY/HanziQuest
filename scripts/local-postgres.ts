/**
 * Local development PostgreSQL without Docker.
 *
 * Runs a real PostgreSQL server (via the `embedded-postgres` binaries) with its
 * data directory in `.local/postgres`. Keep this process running while you
 * develop; press Ctrl+C to stop it. Data persists between runs.
 *
 * Production and CI use a regular PostgreSQL server instead (see docs/DEPLOYMENT.md).
 */
import EmbeddedPostgres from "embedded-postgres";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const port = Number(process.env.LOCAL_PG_PORT ?? 5433);
const dataDir = path.resolve(".local/postgres");
const databases = ["hanziquest", "hanziquest_test"];
// PostgreSQL's own messages, shown only if starting fails (they are noisy otherwise).
const recentLogs: string[] = [];

/**
 * PostgreSQL refuses to run as a Windows administrator ("Run as administrator" terminals, CI
 * runners). `pg_ctl` drops those rights itself, so an elevated terminal starts it that way.
 * `net session` succeeds only in an elevated process.
 */
// LOCAL_PG_USE_PG_CTL=1 forces that path, to test it from a normal terminal.
const elevatedWindows =
  process.platform === "win32" &&
  (process.env.LOCAL_PG_USE_PG_CTL === "1" ||
    spawnSync("net", ["session"], { stdio: "ignore" }).status === 0);
const pgCtl = path.resolve("node_modules/@embedded-postgres/windows-x64/native/bin/pg_ctl.exe");
const serverLog = path.join(dataDir, "server.log");
const pgCtlRun = (args: string[]) =>
  spawnSync(pgCtl, ["-D", dataDir, ...args], { stdio: "ignore" });

async function main() {
  const firstRun = !fs.existsSync(path.join(dataDir, "PG_VERSION"));
  const pg = new EmbeddedPostgres({
    databaseDir: dataDir,
    user: "hanziquest",
    password: "hanziquest",
    port,
    persistent: true,
    // Windows defaults to WIN1252, which cannot store Chinese characters.
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    onLog: (message) => {
      recentLogs.push(String(message).trim());
      if (recentLogs.length > 40) recentLogs.shift();
    },
  });

  if (firstRun) {
    console.log("Initialising local PostgreSQL cluster in .local/postgres ...");
    await pg.initialise();
  }
  if (elevatedWindows) {
    console.log(
      "Administrator terminal: starting PostgreSQL through pg_ctl (it drops those rights).",
    );
    // A server left running by an earlier, interrupted run is reused.
    if (pgCtlRun(["status"]).status !== 0)
      try {
        // stdio "ignore": the server pg_ctl leaves running would otherwise hold our output
        // pipe open, and this call would never return. Its messages go to server.log.
        execFileSync(
          pgCtl,
          ["-D", dataDir, "-o", `-p ${port}`, "-l", serverLog, "-w", "-t", "90", "start"],
          { stdio: "ignore" },
        );
      } catch (error) {
        if (fs.existsSync(serverLog))
          recentLogs.push(...fs.readFileSync(serverLog, "utf8").trim().split("\n").slice(-20));
        throw error;
      }
  } else {
    await pg.start();
  }

  for (const name of databases) {
    try {
      await pg.createDatabase(name);
      console.log(`Created database ${name}`);
    } catch {
      // Already exists.
    }
  }

  console.log(`Local PostgreSQL running on port ${port}`);
  console.log(`DATABASE_URL=postgresql://hanziquest:hanziquest@localhost:${port}/hanziquest`);

  const shutdown = async () => {
    if (elevatedWindows) pgCtlRun(["-m", "fast", "-w", "stop"]);
    else await pg.stop();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  // Keep the process alive.
  setInterval(() => {}, 1 << 30);
}

main().catch((error) => {
  console.error("Could not start the local PostgreSQL:", error ?? "(no details)");
  if (recentLogs.length) console.error(`PostgreSQL said:\n${recentLogs.join("\n")}`);
  console.error("See docs/LOCAL_TESTING.md, Troubleshooting.");
  process.exit(1);
});
