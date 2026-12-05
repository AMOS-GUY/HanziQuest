import { defineConfig, devices } from "@playwright/test";

/**
 * Local tester installation check (docs/LOCAL_TESTING.md). Runs against a local server the
 * tester started (`npm run dev` or `npm start`); it starts no server itself.
 *
 *   LOCAL_CHECK_PHASE=1 npm run test:local-install   # then restart the server
 *   LOCAL_CHECK_PHASE=2 npm run test:local-install
 */
const baseURL = process.env.LOCAL_BASE_URL ?? "http://localhost:3000";
if (!["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname))
  throw new Error("The local installation check only runs against a server on this computer.");

export default defineConfig({
  testDir: "./tests/local-install",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  // `npm run dev` compiles each page on its first visit, which can take a while.
  timeout: 300_000,
  expect: { timeout: 60_000 },
  reporter: [["list"]],
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    ...devices["Desktop Chrome"],
  },
});
