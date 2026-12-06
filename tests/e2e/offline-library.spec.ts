/**
 * Offline character library (D-109). Two overlapping downloaded lessons ("Thanks and goodbye"
 * and "Sorry and please" share 不) give one library that works without a connection: search,
 * lookup with stroke order, reload, removal of one lesson keeping shared characters, a fresh
 * download bringing them back, and sign-out clearing it.
 *
 * Needs the production build (the service worker registers only there).
 */
import { expect, test, type Page } from "@playwright/test";
import {
  completeOnboarding,
  register,
  testOutFirstLessons,
  throwawayPassword,
  uniqueEmail,
} from "./helpers";

test.describe.configure({ timeout: 240_000 });

const L1 = "Thanks and goodbye";
const L2 = "Sorry and please";

async function download(page: Page, title: string) {
  await page.goto("/learn");
  await page.getByRole("link", { name: new RegExp(title) }).click();
  const button = page.getByRole("button", { name: /Download for offline|Update offline copy/ });
  await button.click();
  await expect(page.getByText("Available offline")).toBeVisible();
}

function libraryCount(page: Page) {
  return page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const open = indexedDB.open("hanziquest");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const q = db.transaction("library", "readonly").objectStore("library").count();
          q.onsuccess = () => {
            resolve(q.result);
            db.close();
          };
        };
      }),
  );
}

const cell = (page: Page, hanzi: string) =>
  page.getByRole("list", { name: "Offline characters" }).getByRole("link", {
    name: new RegExp(`^${hanzi}`),
  });

test("downloaded lessons give an offline character library", async ({
  page,
  context,
}, testInfo) => {
  test.skip(!!testInfo.project.use.isMobile, "Offline flow runs once (desktop)");
  test.skip(
    testInfo.project.use.defaultBrowserType !== "chromium",
    "Offline flows run in Chromium",
  );
  const email = uniqueEmail("library");
  await register(page, "Library", email, throwawayPassword());
  await completeOnboarding(page);
  await testOutFirstLessons(email, 2);

  await download(page, L1);
  const afterL1 = await libraryCount(page);
  expect(afterL1).toBeGreaterThan(1);
  await download(page, L2);
  const both = await libraryCount(page);
  // 不 is in both lessons and is stored once.
  expect(both).toBeLessThan(afterL1 + 8);
  expect(both).toBeGreaterThan(afterL1);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });

  await context.setOffline(true);
  await page.goto("/offline");
  await page
    .getByRole("region", { name: "Characters" })
    .getByRole("link", { name: "Characters" })
    .click();
  await expect(page).toHaveURL(/\/offline\/characters$/);
  await expect(page.getByText(`${both} of ${both} characters`)).toBeVisible();

  // Search: pinyin without tones, a meaning word, a character.
  const search = page.getByLabel("Search");
  await search.fill("xie");
  await expect(cell(page, "谢")).toBeVisible();
  await expect(cell(page, "对")).toBeHidden();
  await search.fill("对");
  await expect(cell(page, "对")).toBeVisible();
  await search.fill("zzzz");
  await expect(page.getByText("Nothing in your downloads matches")).toBeVisible();
  await search.fill("bu");
  await cell(page, "不").click();

  // Lookup: facts, stroke order and words from both lessons, all offline.
  await expect(page.getByRole("heading", { level: 2, name: /不/ })).toBeVisible();
  await expect(page.getByRole("img", { name: "Stroke order of 不" })).toBeVisible();
  const words = page.getByRole("region", { name: "In your downloaded lessons" });
  await expect(words).toContainText("不客气");
  await expect(words).toContainText("对不起");
  await expect(page.getByText("Needs a connection")).toBeVisible();

  // A reload offline keeps everything.
  await page.reload();
  await expect(page.getByRole("img", { name: "Stroke order of 不" })).toBeVisible();

  // A character that isn't downloaded says so.
  await page.goto("/offline/characters?c=" + encodeURIComponent("爸"));
  await expect(page.getByText("Not in your downloads")).toBeVisible();

  // Removing the first lesson keeps 不 (still needed by the second) and drops 谢.
  await page.goto("/offline");
  await page
    .getByRole("listitem")
    .filter({ hasText: L1 })
    .getByRole("button", { name: "Remove download" })
    .click();
  await expect(page.getByRole("listitem").filter({ hasText: L1 })).toHaveCount(0);
  await page.goto("/offline/characters");
  await expect(cell(page, "不")).toBeVisible();
  await expect(cell(page, "谢")).toHaveCount(0);
  const afterRemoval = await libraryCount(page);
  expect(afterRemoval).toBe(both - (afterL1 - 1));
  await cell(page, "不").click();
  const remaining = page.getByRole("region", { name: "In your downloaded lessons" });
  await expect(remaining).toContainText("对不起");
  await expect(remaining).not.toContainText("不客气");

  // Back online, a fresh download brings the lesson's characters back.
  await context.setOffline(false);
  await download(page, L1);
  expect(await libraryCount(page)).toBe(both);

  // Signing out clears the library from this device.
  await page.goto("/profile");
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 20_000 });
  expect(await libraryCount(page)).toBe(0);
});

test("the offline character page fits a phone screen", async ({ page, context }, testInfo) => {
  test.skip(!!testInfo.project.use.isMobile, "Runs once (desktop project, phone viewport)");
  test.skip(
    testInfo.project.use.defaultBrowserType !== "chromium",
    "Offline flows run in Chromium",
  );
  const email = uniqueEmail("library-phone");
  await register(page, "Library Phone", email, throwawayPassword());
  await completeOnboarding(page);
  await download(page, "Saying hello");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await context.setOffline(true);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/offline/characters?c=" + encodeURIComponent("好"));
  await expect(page.getByRole("img", { name: "Stroke order of 好" })).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
