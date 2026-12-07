/**
 * Shared candidate sets (D-113) in a real browser against the real server:
 *
 * - two lessons of a level and a review round store the level's candidate set once; the second
 *   download doesn't receive it again;
 * - practice works offline from the shared set; removing a download keeps the set while another
 *   one names it, and the last removal deletes it; queued results are kept;
 * - sign-out clears the sets;
 * - downloads stored before D-113 (candidates inline), fully or partly migrated, are migrated on
 *   the next visit without losing queued results or unfinished writing, and again safely.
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

test.describe.configure({ timeout: 300_000 });

test.beforeEach(({}, testInfo) => {
  test.skip(!!testInfo.project.use.isMobile, "Runs once (desktop)");
  test.skip(
    testInfo.project.use.defaultBrowserType !== "chromium",
    "Offline flows run in Chromium",
  );
});

const L1 = "Thanks and goodbye";
const L2 = "Sorry and please";
const counter = (page: Page) => page.locator("text=/^\\d+\\/\\d+$/").first();

interface StoredPackage {
  lessonId: string;
  title: string;
  payload: { candidates?: unknown[]; candidateSet?: string; exercises: unknown[] };
}

/** Rows in one IndexedDB store (empty when the store or database is missing). */
function storeRows<T = Record<string, unknown>>(page: Page, store: string) {
  return page.evaluate(
    (store) =>
      new Promise<T[]>((resolve) => {
        const open = indexedDB.open("hanziquest");
        open.onerror = () => resolve([]);
        open.onsuccess = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains(store)) {
            db.close();
            resolve([]);
            return;
          }
          const q = db.transaction(store, "readonly").objectStore(store).getAll();
          q.onsuccess = () => {
            resolve(q.result as T[]);
            db.close();
          };
        };
      }),
    store,
  ) as Promise<T[]>;
}
const sets = (page: Page) => storeRows<{ id: string }>(page, "candidateSets");
const packages = (page: Page) => storeRows<StoredPackage>(page, "packages");
const outboxCount = async (page: Page) => (await storeRows(page, "outbox")).length;

/**
 * Puts downloads back the way a device stored them before D-113: candidates inline, no shared
 * set. `titles` picks the packages; `dropSets` also deletes the stored sets (a device that was
 * never migrated) instead of leaving them (a migration that stopped part-way).
 */
function unmigrate(page: Page, titles: string[], dropSets: boolean) {
  return page.evaluate(
    ({ titles, dropSets }) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open("hanziquest");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction(["packages", "candidateSets"], "readwrite");
          const setsStore = tx.objectStore("candidateSets");
          const pkgStore = tx.objectStore("packages");
          const all = setsStore.getAll();
          all.onsuccess = () => {
            const byId = new Map(
              (all.result as { id: string; characters: unknown[] }[]).map((s) => [s.id, s]),
            );
            const pkgs = pkgStore.getAll();
            pkgs.onsuccess = () => {
              for (const p of pkgs.result as {
                title: string;
                payload: { candidates?: unknown[]; candidateSet?: string };
              }[]) {
                if (!titles.includes(p.title) || !p.payload.candidateSet) continue;
                p.payload.candidates = byId.get(p.payload.candidateSet)!.characters;
                delete p.payload.candidateSet;
                pkgStore.put(p);
              }
              if (dropSets) setsStore.clear();
            };
          };
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { titles, dropSets },
  );
}

/** Opens a lesson and downloads it; returns the request's held sets and the response body. */
async function download(page: Page, title: string) {
  await page.goto("/learn");
  await page.getByRole("link", { name: new RegExp(title) }).click();
  const responded = page.waitForResponse(
    (r) => /\/api\/lessons\/[^/]+\/download$/.test(r.url()) && r.request().method() === "POST",
  );
  await page.getByRole("button", { name: /Download for offline|Update offline copy/ }).click();
  const response = await responded;
  await expect(page.getByText("Available offline")).toBeVisible();
  return {
    held: (JSON.parse(response.request().postData() ?? "{}") as { candidateSets?: string[] })
      .candidateSets,
    body: (await response.json()) as { candidateSet?: { id: string }; payload: object },
    bytes: (await response.body()).length,
  };
}

/** Writes the current exercise, checks it and waits for the queued-result notice. */
async function answerOffline(page: Page) {
  await writeCurrentExercise(page);
  const check = page.getByRole("button", { name: "Check" });
  if (await check.isVisible()) await check.click();
  await expect(page.getByText("Saved on this device. It will sync")).toBeVisible({
    timeout: 15_000,
  });
}

/** Draws `n` short lines on the writing canvas (unfinished writing). */
async function drawLines(page: Page, n: number) {
  await page.locator("canvas").first().waitFor();
  await page.evaluate(async (n) => {
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const canvas = document.querySelector("canvas")!;
    const rect = canvas.getBoundingClientRect();
    for (let i = 0; i < n; i += 1) {
      const y = rect.top + rect.height * (0.25 + 0.15 * i);
      const fire = (type: string, x: number) =>
        canvas.dispatchEvent(
          new PointerEvent(type, {
            clientX: rect.left + rect.width * x,
            clientY: y,
            pointerId: 1,
            pointerType: "pen",
            isPrimary: true,
            button: 0,
            buttons: type === "pointerup" ? 0 : 1,
            bubbles: true,
          }),
        );
      fire("pointerdown", 0.2);
      for (let k = 1; k <= 10; k += 1) fire("pointermove", 0.2 + 0.06 * k);
      fire("pointerup", 0.8);
      await sleep(80);
    }
  }, n);
}

test("lessons and a review round share one candidate set; removals keep what others need", async ({
  page,
  context,
}) => {
  const email = uniqueEmail("shared-sets");
  await register(page, "Shared Sets", email, throwawayPassword());
  await completeOnboarding(page);
  // Tested-out lessons unlock L1 and L2 and give characters due for review.
  await testOutFirstLessons(email, 2);

  const first = await download(page, L1);
  expect(first.held).toEqual([]);
  const id = first.body.candidateSet!.id;
  expect(id).toMatch(/^cs1-/);
  expect(first.body.payload).not.toHaveProperty("candidates");
  expect((await sets(page)).map((s) => s.id)).toEqual([id]);

  // The second lesson of the level names the held set and doesn't receive it again.
  const second = await download(page, L2);
  expect(second.held).toEqual([id]);
  expect(second.body.candidateSet).toBeUndefined();
  expect(second.bytes).toBeLessThan(first.bytes / 3);
  expect(await sets(page)).toHaveLength(1);
  for (const p of await packages(page)) {
    expect(p.payload.candidates).toBeUndefined();
    expect(p.payload.candidateSet).toBe(id);
  }

  // A review round of the same level shares it too.
  await page.goto("/review");
  const reviewed = page.waitForResponse((r) => r.url().endsWith("/api/reviews/download"));
  await page.getByRole("button", { name: "Download this round for offline" }).click();
  const review = (await (await reviewed).json()) as { candidateSet?: unknown; payload: object };
  expect(review.candidateSet).toBeUndefined();
  expect(review.payload).toMatchObject({ candidateSet: id });
  await expect(page.getByText(/\d+ reviews? available offline/)).toBeVisible();
  expect(await sets(page)).toHaveLength(1);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });

  // Offline: practice checks writing with the shared set, and stroke order still plays.
  await context.setOffline(true);
  await page.goto("/offline");
  await expect(page.getByText(/Handwriting check data shared by your downloads/)).toBeVisible();
  await page.getByRole("listitem").filter({ hasText: L2 }).getByRole("link").click();
  await expect(page).toHaveURL(/\/offline\/practice/);
  await answerOffline(page);
  expect(await outboxCount(page)).toBe(1);
  await page.goto("/offline/characters?c=" + encodeURIComponent("不"));
  await expect(page.getByRole("img", { name: "Stroke order of 不" })).toBeVisible();

  // Removing one lesson keeps the set (L2 and the round still name it).
  await page.goto("/offline");
  const remove = (title: string) =>
    page
      .getByRole("listitem")
      .filter({ hasText: title })
      .getByRole("button", { name: "Remove download" })
      .click();
  await remove(L1);
  await expect(page.getByRole("listitem").filter({ hasText: L1 })).toHaveCount(0);
  expect(await sets(page)).toHaveLength(1);
  await remove(L2);
  await expect(page.getByRole("listitem").filter({ hasText: L2 })).toHaveCount(0);
  expect(await sets(page)).toHaveLength(1);
  // The last download naming it goes: so does the set. The queued result stays.
  await page.getByRole("button", { name: "Remove this round" }).click();
  await expect(page.getByRole("region", { name: "Review" })).toHaveCount(0);
  await expect.poll(async () => (await sets(page)).length).toBe(0);
  expect(await outboxCount(page)).toBe(1);

  // Online again: the result syncs, and a new download brings the set back.
  await context.setOffline(false);
  await expect.poll(() => outboxCount(page), { timeout: 90_000, intervals: [1_000] }).toBe(0);
  const again = await download(page, L1);
  expect(again.held).toEqual([]);
  expect(again.body.candidateSet?.id).toBe(id);
  expect(await sets(page)).toHaveLength(1);

  // Signing out clears the sets with the downloads.
  await page.goto("/profile");
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 20_000 });
  expect(await sets(page)).toHaveLength(0);
});

test("downloads stored before shared sets are migrated without losing work", async ({
  page,
  context,
}) => {
  const email = uniqueEmail("sets-migrate");
  await register(page, "Sets Migrate", email, throwawayPassword());
  await completeOnboarding(page);
  await testOutFirstLessons(email, 1);
  await download(page, "Saying hello");
  await download(page, L1);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  const [id] = (await sets(page)).map((s) => s.id);

  // Offline, part-way through a lesson: one queued answer and unfinished writing.
  await context.setOffline(true);
  await page.goto("/offline");
  await page.getByRole("listitem").filter({ hasText: L1 }).getByRole("link").click();
  await expect(page).toHaveURL(/\/offline\/practice/);
  await answerOffline(page);
  await page.getByRole("button", { name: "Continue" }).click();
  // On to an exercise written on the canvas (guided tracing doesn't keep drafts).
  for (let i = 0; ; i += 1) {
    await page.locator("[role=application] svg, canvas").first().waitFor();
    if ((await page.locator("[role=application]").count()) === 0) break;
    if (i === 10) throw new Error("No writing exercise found");
    await answerOffline(page);
    await page.getByRole("button", { name: "Continue" }).click();
  }
  const at = (await counter(page).textContent())!;
  await drawLines(page, 2);
  await expect(page.getByText("2 strokes")).toBeVisible();
  await expect.poll(async () => (await storeRows(page, "drafts")).length).toBe(1);
  const queued = await outboxCount(page);
  expect(queued).toBeGreaterThan(0);

  // This device now looks as it did before D-113: candidates inline, no shared set.
  await unmigrate(page, ["Saying hello", L1], true);
  expect(await sets(page)).toHaveLength(0);
  expect((await packages(page)).every((p) => Array.isArray(p.payload.candidates))).toBe(true);

  // The next visit migrates both downloads into one set; the place, the drawing and the queue
  // are all still there.
  await page.reload();
  await expect(page.getByText("Your unfinished writing was restored")).toBeVisible();
  await expect(page.getByText("2 strokes")).toBeVisible();
  await expect(counter(page)).toHaveText(at);
  await expect.poll(async () => (await sets(page)).map((s) => s.id)).toEqual([id]);
  await expect
    .poll(async () => (await packages(page)).filter((p) => p.payload.candidates).length)
    .toBe(0);
  expect(await outboxCount(page)).toBe(queued);

  // A migration that stopped part-way (one download migrated, one not) finishes; running it
  // again changes nothing.
  await unmigrate(page, ["Saying hello"], false);
  await page.reload();
  await expect
    .poll(async () => (await packages(page)).filter((p) => p.payload.candidates).length)
    .toBe(0);
  await page.reload();
  await expect(counter(page)).toHaveText(at);
  expect((await sets(page)).map((s) => s.id)).toEqual([id]);

  // Writing is still checked on the device after the migration.
  await page.getByRole("button", { name: "Clear" }).click();
  await answerOffline(page);
  expect(await outboxCount(page)).toBe(queued + 1);

  // Back online, everything queued syncs.
  await context.setOffline(false);
  await expect.poll(() => outboxCount(page), { timeout: 90_000, intervals: [1_000] }).toBe(0);
});
