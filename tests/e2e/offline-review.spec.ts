/**
 * Offline review rounds (D-104). A learner downloads the current review round online, loses the
 * connection, writes the whole round from the offline page, and the results sync when the
 * connection is back: the reviewed characters are then no longer due. Nothing changes the
 * schedule until the server has graded the synced attempts.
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
  writeCurrentExercise,
} from "./helpers";

test.describe.configure({ timeout: 240_000 });

/**
 * Keeps a read-write transaction on `reviewPacks` alive until `window.releaseReviewPacks()`, so
 * any other write to the stored round waits behind it.
 */
async function holdReviewPacks(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open("hanziquest");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          let held = true;
          (window as unknown as { releaseReviewPacks(): void }).releaseReviewPacks = () => {
            held = false;
          };
          const tx = open.result.transaction("reviewPacks", "readwrite");
          const store = tx.objectStore("reviewPacks");
          const spin = () => {
            if (held) store.count().onsuccess = spin;
          };
          tx.oncomplete = () => open.result.close();
          spin();
          resolve();
        };
      }),
  );
}

test("a review round downloaded online can be written offline and syncs later", async ({
  page,
  context,
}, testInfo) => {
  test.skip(!!testInfo.project.use.isMobile, "Offline flow runs once (desktop)");
  const email = uniqueEmail(testInfo.project.name);
  await register(page, "Offline Review", email, throwawayPassword());
  await completeOnboarding(page);
  // Tested-out lessons give placement checks: characters due for one written review.
  await testOutFirstLessons(email, 1);

  await page.goto("/review");
  const dueTitle = page.getByText(/^\d+ characters? to review$/);
  await expect(dueTitle).toBeVisible();
  const dueBefore = Number((await dueTitle.textContent())!.split(" ")[0]);

  await page.getByRole("button", { name: "Download this round for offline" }).click();
  const available = page.getByText(/\d+ reviews? available offline/);
  await expect(available).toBeVisible();
  const round = Number(/(\d+) review/.exec((await available.textContent())!)![1]);
  expect(round).toBe(Math.min(dueBefore, 10));
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });

  await context.setOffline(true);
  await page.goto("/offline");
  const reviewCard = page.getByRole("region", { name: "Review" });
  await expect(reviewCard).toContainText(`${round} character`);
  await reviewCard.getByRole("link", { name: "Review" }).click();
  await expect(page).toHaveURL(/\/offline\/review$/);

  const counter = page.locator("text=/^\\d+\\/\\d+$/").first();
  await expect(counter).toHaveText(`1/${round}`);
  for (let i = 0; i < round; i += 1) {
    await expect(counter).toHaveText(`${i + 1}/${round}`);
    await writeCurrentExercise(page);
    const check = page.getByRole("button", { name: "Check" });
    if (await check.isVisible()) await check.click();
    await expect(page.getByText("Saved on this device. It will sync")).toBeVisible({
      timeout: 15_000,
    });
    if (i + 1 < round) {
      await page.getByRole("button", { name: "Continue" }).click();
    } else {
      // Hold the stored round open so its removal has to wait: the summary (and its way out)
      // must not appear before the used-up round is gone (main CI failure on d992150).
      await holdReviewPacks(page);
      await page.getByRole("button", { name: "Finish" }).click();
      await expect(page.getByRole("status").filter({ hasText: "Saving your round" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Review done!" })).toHaveCount(0);
      await page.evaluate(() =>
        (window as unknown as { releaseReviewPacks(): void }).releaseReviewPacks(),
      );
    }
  }
  await expect(page.getByRole("heading", { name: "Review done!" })).toBeVisible();
  // The summary appears only once the used-up round is gone from the device, so leaving at once
  // can't keep it (main CI failure on d992150).
  expect(
    await page.evaluate(
      () =>
        new Promise<number[]>((resolve, reject) => {
          const open = indexedDB.open("hanziquest");
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const tx = open.result.transaction(["reviewPacks", "runs"], "readonly");
            const packs = tx.objectStore("reviewPacks").count();
            const runs = tx.objectStore("runs").getAll();
            tx.oncomplete = () => {
              const review = (runs.result as { kind: string }[]).filter((r) => r.kind === "review");
              open.result.close();
              resolve([packs.result, review.length]);
            };
          };
        }),
    ),
  ).toEqual([0, 0]);

  // Still offline: the round is used up, and its results wait on this device.
  await page.goto("/offline");
  await expect(page.getByRole("region", { name: "Review" })).toHaveCount(0);
  await expect(
    page.getByText(`${round} result${round === 1 ? "" : "s"} saved on this device`),
  ).toBeVisible();

  // Back online, the sync manager uploads the queue by itself.
  await context.setOffline(false);
  await expect(page.getByText(/saved on this device, not synced yet/)).toHaveCount(0, {
    timeout: 20_000,
  });
  await expect(page.getByText(/couldn't be added to your progress/)).toHaveCount(0);

  // The server graded the synced attempts: the reviewed characters are no longer due.
  await page.goto("/review");
  if (dueBefore > round) {
    await expect(page.getByText(`${dueBefore - round} characters to review`)).toBeVisible();
  } else {
    await expect(page.getByText("You're all caught up")).toBeVisible();
  }
});
