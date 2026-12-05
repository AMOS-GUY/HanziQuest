/**
 * Offline acceptance for the V3 features (D-099). The V3 screens (Home's plan and challenges,
 * Review, practice checks, the character library) are online pages: offline, the service worker
 * must show the offline practice page instead of a browser error, and nothing the learner did
 * may be lost. A practice check interrupted by a lost connection keeps its answers (on the page
 * and across a reload) and submits once the connection is back; nothing is scored offline.
 *
 * Needs the production build (the service worker registers only there).
 */
import { expect, test } from "@playwright/test";
import {
  completeOnboarding,
  register,
  testOutFirstLessons,
  throwawayPassword,
  uniqueEmail,
  writeCurrentExercise,
} from "./helpers";

test.describe.configure({ timeout: 180_000 });

test("V3 pages fall back offline, and an interrupted practice check keeps its answers", async ({
  page,
  context,
}, testInfo) => {
  test.skip(!!testInfo.project.use.isMobile, "Offline flow runs once (desktop)");
  const email = uniqueEmail(testInfo.project.name);
  await register(page, "Offline Checks", email, throwawayPassword());
  await completeOnboarding(page);
  await testOutFirstLessons(email, 3);

  await page.goto("/checks");
  await page.getByRole("button", { name: "Start a check" }).click();
  await expect(page).toHaveURL(/\/checks\/[^/]+$/);
  const checkUrl = page.url();
  const groups = page.locator("fieldset");
  await expect(groups).toHaveCount(10);
  for (let i = 0; i < 10; i++) await groups.nth(i).getByRole("radio").first().check();
  const checked = page.locator('input[type="radio"]:checked');
  await expect(checked).toHaveCount(10);

  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await context.setOffline(true);

  // Submitting offline keeps the form and every answer, and says nothing was submitted.
  await page.getByRole("button", { name: "Submit answers" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "nothing was submitted" })).toBeVisible();
  await expect(checked).toHaveCount(10);

  // The V3 screens fall back to the offline page instead of a browser error.
  for (const path of ["/home", "/review", "/checks", "/characters", "/vocabulary"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Offline practice" }), path).toBeVisible();
  }

  // Back online: the open check comes back with the answers restored, then submits once.
  await context.setOffline(false);
  await page.goto(checkUrl);
  await expect(groups).toHaveCount(10);
  await expect(checked).toHaveCount(10);
  await page.getByRole("button", { name: "Submit answers" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^\d+\/10 correct$/ })).toBeVisible();

  // The result is final: reloading shows the same result, not a fresh form.
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: /^\d+\/10 correct$/ })).toBeVisible();
  await expect(page.locator("fieldset")).toHaveCount(0);
});

test("writing done offline syncs into the V3 Home and character library", async ({
  page,
  context,
}, testInfo) => {
  test.skip(!!testInfo.project.use.isMobile, "Offline flow runs once (desktop)");
  await register(page, "Offline Sync", uniqueEmail(testInfo.project.name), throwawayPassword());
  await completeOnboarding(page);

  await page.goto("/characters?filter=not-started");
  await expect(page.getByRole("link", { name: /^你/ })).toBeVisible();

  await page.goto("/home");
  await page.getByRole("link", { name: "Start" }).click();
  await page.getByRole("button", { name: "Download for offline" }).click();
  await expect(page.getByText("Available offline")).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });

  await context.setOffline(true);
  await page.goto("/learn");
  await page.getByRole("link", { name: "Practise" }).click();
  await writeCurrentExercise(page);
  const check = page.getByRole("button", { name: "Check" });
  if (await check.isVisible()) await check.click();
  await expect(page.getByText("Saved on this device. It will sync")).toBeVisible({
    timeout: 15_000,
  });

  await context.setOffline(false);
  await expect(
    page.getByRole("status").filter({ hasText: /saved on this device|Syncing/ }),
  ).toHaveCount(0, { timeout: 20_000 });

  // The synced attempt counts: 你 is no longer "New" in the (SQL) character library, and
  // Home's plan and weekly challenges still render for the learner.
  await page.goto("/characters?filter=not-started");
  await expect(page.getByRole("link", { name: /^你/ })).toHaveCount(0);
  await page.goto("/home");
  await expect(page.getByRole("list", { name: "Today's plan" })).toBeVisible();
  await expect(page.getByRole("region", { name: "This week" })).toContainText("no XP or rewards");
});
