/**
 * Offline reliability (D-108): a reload in the middle of a downloaded lesson continues where the
 * learner stopped; an expired sign-in and a failing server keep results on the device and say
 * so; a removed download keeps unsynced results; the offline page fits a phone screen.
 *
 * Needs the production build (the service worker registers only there).
 */
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import {
  completeOnboarding,
  register,
  throwawayPassword,
  uniqueEmail,
  writeCurrentExercise,
} from "./helpers";

test.describe.configure({ timeout: 240_000 });

function pendingCount(page: Page) {
  return page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const open = indexedDB.open("hanziquest");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const q = db.transaction("outbox", "readonly").objectStore("outbox").getAll();
          q.onsuccess = () => {
            resolve(
              (q.result as { status: string }[]).filter((e) => e.status === "pending").length,
            );
            db.close();
          };
        };
      }),
  );
}

/** How many answers the saved run holds (0 when none is saved). */
function savedAnswers(page: Page) {
  return page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const open = indexedDB.open("hanziquest");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const q = db.transaction("runs", "readonly").objectStore("runs").getAll();
          q.onsuccess = () => {
            const runs = q.result as { results: Record<string, string> }[];
            resolve(runs.reduce((n, r) => n + Object.keys(r.results).length, 0));
            db.close();
          };
        };
      }),
  );
}

/** Registers, downloads the first lesson and opens it from the offline page, offline. */
async function startOfflineLesson(page: Page, context: BrowserContext, name: string) {
  const email = uniqueEmail(name);
  const password = throwawayPassword();
  await register(page, name, email, password);
  await completeOnboarding(page);
  await page.getByRole("link", { name: "Start" }).click();
  await page.getByRole("button", { name: "Download for offline" }).click();
  await expect(page.getByText("Available offline")).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await context.setOffline(true);
  await page.goto("/offline");
  await page.getByRole("link", { name: "Practise" }).click();
  await expect(page).toHaveURL(/\/offline\/practice/);
  return { email, password };
}

async function answerCurrent(page: Page) {
  await writeCurrentExercise(page);
  const check = page.getByRole("button", { name: "Check" });
  if (await check.isVisible()) await check.click();
  await expect(page.getByText("Saved on this device. It will sync")).toBeVisible({
    timeout: 15_000,
  });
}

test.beforeEach(({}, testInfo) => {
  test.skip(!!testInfo.project.use.isMobile, "Offline flows run once (desktop)");
  test.skip(
    testInfo.project.use.defaultBrowserType !== "chromium",
    "Needs Chromium request routing for service-worker pages",
  );
});

test("a reload offline continues the lesson where the learner stopped", async ({
  page,
  context,
}) => {
  await startOfflineLesson(page, context, "Resume");
  const counter = page.locator("text=/^\\d+\\/\\d+$/").first();
  await expect(counter).toHaveText(/^1\/\d+$/);
  const total = Number((await counter.textContent())!.split("/")[1]);
  expect(total).toBeGreaterThan(2);

  await answerCurrent(page);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(counter).toHaveText(`2/${total}`);
  await answerCurrent(page);
  expect(await pendingCount(page)).toBe(2);
  await expect.poll(() => savedAnswers(page)).toBe(2);

  // Reload while still offline: the service worker serves the page, the run continues at 3.
  await page.reload();
  await expect(page.getByText("Continuing where you stopped")).toBeVisible();
  await expect(counter).toHaveText(`3/${total}`);
  await page.goto("/offline");
  await expect(page.getByRole("link", { name: "Continue" })).toBeVisible();

  // Removing the download keeps the unsynced results.
  await page.getByRole("button", { name: "Remove download" }).click();
  await expect(page.getByText("No lessons downloaded")).toBeVisible();
  expect(await pendingCount(page)).toBe(2);

  await context.setOffline(false);
  await expect.poll(() => pendingCount(page), { timeout: 30_000 }).toBe(0);
});

test("an expired sign-in keeps results on the device until the learner signs in", async ({
  page,
  context,
}) => {
  const { email, password } = await startOfflineLesson(page, context, "Expired");
  await answerCurrent(page);

  await context.clearCookies();
  await context.setOffline(false);
  await page.goto("/offline");
  await expect(page.getByText("Your sign-in has expired")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Sign in to sync 1")).toBeVisible();
  expect(await pendingCount(page)).toBe(1);

  await page.getByRole("link", { name: "Sign in again to sync them" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/home$/, { timeout: 20_000 });
  await expect.poll(() => pendingCount(page), { timeout: 30_000 }).toBe(0);
});

test("a failing server keeps results and a retry syncs them", async ({ page, context }) => {
  await startOfflineLesson(page, context, "Retry");
  await answerCurrent(page);

  await context.route("**/api/sync", (route) =>
    route.fulfill({ status: 503, contentType: "application/json", body: "{}" }),
  );
  await context.setOffline(false);
  await page.goto("/offline");
  await expect(page.getByText("The server couldn't take your results just now")).toBeVisible({
    timeout: 30_000,
  });
  expect(await pendingCount(page)).toBe(1);

  await context.unroute("**/api/sync");
  await page.getByRole("button", { name: "Sync now" }).click();
  await expect(page.getByText("Everything is synced.")).toBeVisible({ timeout: 30_000 });
  expect(await pendingCount(page)).toBe(0);
});

test("the offline page fits a phone screen", async ({ page, context }) => {
  await startOfflineLesson(page, context, "Phone");
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/offline");
  await expect(page.getByRole("heading", { name: "What works offline" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove download" })).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
