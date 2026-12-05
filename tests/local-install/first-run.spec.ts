/**
 * Local tester installation check (docs/LOCAL_TESTING.md). It plays a new tester on a fresh
 * local install, over HTTP only, against a server the person started themselves:
 *
 *   phase 1: register a synthetic learner, onboard, finish the first lesson by writing every
 *            exercise, log out, log in again;
 *   (restart the server between the phases)
 *   phase 2: log in again and check that the progress survived the restart.
 *
 * The account is synthetic (`local-check-…@example.test`, a random password). Phase 1 keeps it
 * in `.local/local-install-account.json` for phase 2; `.local/` is git-ignored.
 * Never run it against a hosted server: it refuses anything that isn't localhost.
 */
import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { completeOnboarding, register, writeCurrentExercise } from "../e2e/helpers";

const PHASE = process.env.LOCAL_CHECK_PHASE ?? "1";
const ACCOUNT_FILE = path.resolve(".local", "local-install-account.json");

test.describe.configure({ mode: "serial", timeout: 300_000 });

type Account = { email: string; password: string };

function newAccount(): Account {
  const id = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
  return {
    email: `local-check-${id}@example.test`,
    password: `local-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`,
  };
}

async function logIn(page: Page, { email, password }: Account) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/home$/, { timeout: 30_000 });
}

async function totalXp(page: Page) {
  await page.goto("/progress");
  await expect(page.getByRole("heading", { level: 1, name: "Your progress" })).toBeVisible();
  const value = page.getByText("Total XP").locator("xpath=preceding-sibling::p[1]");
  await expect(value).toBeVisible();
  return Number((await value.textContent())!.replace(/\D/g, "") || "0");
}

test("the server is local and healthy", async ({ request }) => {
  const health = await request.get("/api/health");
  expect(health.status()).toBe(200);
  const body = await health.json();
  expect(body).toMatchObject({ status: "ok", database: "ok", migrations: "ok" });
  expect(["development", "production"]).toContain(body.environment);
  // `npm run dev` compiles each page on its first visit: warm the public ones up, so a click
  // doesn't land before the page has loaded its scripts.
  for (const route of ["/", "/register", "/login", "/privacy", "/terms", "/beta-guide"])
    expect((await request.get(route)).status(), route).toBe(200);
});

if (PHASE === "1") {
  test("phase 1: a new learner registers, onboards, finishes lesson 1, logs out and in", async ({
    page,
  }) => {
    const account = newAccount();
    // Wait until the sign-up page is fully loaded (scripts included) before using it.
    await page.goto("/register");
    await page.waitForLoadState("networkidle");
    await register(page, "Local tester", account.email, account.password);
    await completeOnboarding(page);
    fs.mkdirSync(path.dirname(ACCOUNT_FILE), { recursive: true });
    fs.writeFileSync(ACCOUNT_FILE, JSON.stringify(account));

    // The learning path: lesson 1 open, later lessons locked.
    await page.goto("/learn");
    await expect(page.getByRole("link", { name: /^1\. Saying hello/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /^3\. Sorry and please.*Locked/ })).toBeVisible();

    // Lesson 1, writing every exercise.
    await page.goto("/home");
    await page.getByRole("link", { name: "Start" }).click();
    await expect(page.getByRole("heading", { name: "Saying hello" })).toBeVisible();
    await page.getByRole("link", { name: /Start practice/ }).click();
    await expect(page).toHaveURL(/\/practice\/lesson\//);
    const counter = page.locator("text=/^\\d+\\/\\d+$/").first();
    await expect(counter).toBeVisible({ timeout: 30_000 });
    const total = Number((await counter.textContent())!.split("/")[1]);
    for (let i = 0; i < total; i += 1) {
      await expect(counter).toHaveText(`${i + 1}/${total}`);
      await writeCurrentExercise(page);
      const check = page.getByRole("button", { name: "Check" });
      if (await check.isVisible()) await check.click();
      await expect(page.getByText("Saved")).toBeVisible({ timeout: 30_000 });
      await expect(
        page
          .getByRole("status")
          .filter({ hasText: /Excellent|Good/ })
          .first(),
      ).toBeVisible();
      await page.getByRole("button", { name: i + 1 < total ? "Continue" : "Finish" }).click();
    }
    await expect(page.getByRole("heading", { name: "Lesson complete!" })).toBeVisible({
      timeout: 30_000,
    });
    expect(await totalXp(page)).toBeGreaterThan(0);

    // Stroke order of a character from the lesson.
    await page.goto(`/characters/${encodeURIComponent("你")}`);
    await expect(page.getByRole("img", { name: "Stroke order of 你" })).toBeVisible();

    // Feedback page is reachable.
    await page.goto("/feedback");
    await expect(page.getByRole("heading", { level: 1, name: "Send feedback" })).toBeVisible();

    // Log out, then in again.
    await page.goto("/profile");
    await page.getByRole("button", { name: "Log out" }).click();
    await expect(page).toHaveURL(/\/login|\/$/, { timeout: 30_000 });
    await page.goto("/home");
    await expect(page).toHaveURL(/\/login/);
    await logIn(page, account);
  });
}

if (PHASE === "2") {
  test("phase 2: after a server restart, the learner logs in and the progress is still there", async ({
    page,
  }) => {
    const account = JSON.parse(fs.readFileSync(ACCOUNT_FILE, "utf8")) as Account;
    await logIn(page, account);
    await page.goto("/learn");
    await expect(page.getByRole("link", { name: /^1\. Saying hello.*Completed/ })).toBeVisible();
    await expect(
      page.getByRole("link", { name: /^2\. Thanks and goodbye.*Up next/ }),
    ).toBeVisible();
    expect(await totalXp(page)).toBeGreaterThan(0);
  });
}
