/**
 * Handwriting persistence (D-110), in a real browser against the real server:
 *
 * - unfinished writing survives a reload and a browser restart, without resetting the lesson;
 * - a checked answer whose response was lost is not counted twice after a reload;
 * - a server error keeps the answer on the device until it syncs;
 * - unfinished writing in a downloaded lesson survives a reload offline;
 * - sign-out and another account never see the drawing;
 * - cleared or unavailable storage degrades without breaking practice.
 *
 * Needs the production build (`next start`); the offline case needs the service worker.
 */
import {
  chromium,
  expect,
  test,
  type BrowserContext,
  type Page,
  type TestInfo,
} from "@playwright/test";
import {
  completeOnboarding,
  register,
  throwawayPassword,
  uniqueEmail,
  writeCurrentExercise,
} from "./helpers";

test.describe.configure({ timeout: 300_000 });

test.beforeEach(({}, testInfo) => {
  test.skip(!!testInfo.project.use.isMobile, "Runs once (desktop)");
  test.skip(
    testInfo.project.use.defaultBrowserType !== "chromium",
    "Uses Chromium request routing and a persistent profile",
  );
});

const counter = (page: Page) => page.locator("text=/^\\d+\\/\\d+$/").first();
const restored = (page: Page) => page.getByText("Your unfinished writing was restored");

/** Rows in one IndexedDB store (0 when the store or database is missing). */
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
const draftCount = async (page: Page) => (await storeRows(page, "drafts")).length;
const outboxCount = async (page: Page) => (await storeRows(page, "outbox")).length;

/** Draws `n` short lines on the writing canvas (a learner part-way through a character). */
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

/** Answers the current exercise correctly and moves on. */
async function answerAndContinue(page: Page) {
  await writeCurrentExercise(page);
  const check = page.getByRole("button", { name: "Check" });
  if (await check.isVisible()) await check.click();
  await expect(page.getByRole("button", { name: /^(Continue|Finish)$/ })).toBeEnabled({
    timeout: 15_000,
  });
  await page.getByRole("button", { name: "Continue" }).click();
}

/** Moves on (answering) until the current exercise is written on the canvas. */
async function toWritingExercise(page: Page) {
  for (let i = 0; i < 10; i += 1) {
    await page.locator("[role=application] svg, canvas").first().waitFor();
    if ((await page.locator("[role=application]").count()) === 0) return;
    await answerAndContinue(page);
  }
  throw new Error("No writing exercise found");
}

/** Registers and opens the first lesson's practice online. Returns its URL. */
async function startLesson(page: Page, name: string) {
  const email = uniqueEmail(name);
  const password = throwawayPassword();
  await register(page, name, email, password);
  await completeOnboarding(page);
  await page.getByRole("link", { name: "Start" }).click();
  await page.getByRole("link", { name: /Start practice/ }).click();
  await expect(page).toHaveURL(/\/practice\/lesson\//);
  await expect(counter(page)).toHaveText(/^1\/\d+$/);
  return { email, password, url: page.url() };
}

async function serverCounts(email: string) {
  const { Client } = await import("pg");
  await import("dotenv/config");
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const { rows } = await client.query<{ attempts: string; distinct_events: string; xp: string }>(
      `SELECT
         (SELECT count(*) FROM "ExerciseAttempt" a WHERE a."userId" = u.id) AS attempts,
         (SELECT count(DISTINCT a."clientEventId") FROM "ExerciseAttempt" a WHERE a."userId" = u.id)
           AS distinct_events,
         (SELECT count(*) FROM "XPTransaction" x
            WHERE x."userId" = u.id AND x.reason = 'EXERCISE_COMPLETED') AS xp
       FROM "User" u WHERE u.email = $1`,
      [email],
    );
    const r = rows[0]!;
    return { attempts: Number(r.attempts), events: Number(r.distinct_events), xp: Number(r.xp) };
  } finally {
    await client.end();
  }
}

function baseURL(testInfo: TestInfo) {
  return testInfo.project.use.baseURL!;
}

test("unfinished writing survives a reload and a browser restart", async ({}, testInfo) => {
  const profile = testInfo.outputPath("profile");
  let context: BrowserContext = await chromium.launchPersistentContext(profile, {
    baseURL: baseURL(testInfo),
  });
  let page = context.pages()[0] ?? (await context.newPage());
  const { url } = await startLesson(page, "Draft");

  // One answer first, so continuing can't be mistaken for starting over.
  await answerAndContinue(page);
  await toWritingExercise(page);
  const at = (await counter(page).textContent())!;
  expect(at.startsWith("1/")).toBe(false);

  await drawLines(page, 2);
  await expect(page.getByText("2 strokes")).toBeVisible();
  await expect.poll(() => draftCount(page)).toBe(1);

  await page.reload();
  await expect(restored(page)).toBeVisible();
  await expect(page.getByText("2 strokes")).toBeVisible();
  await expect(counter(page)).toHaveText(at);

  // Close the browser and open it again.
  await context.close();
  context = await chromium.launchPersistentContext(profile, { baseURL: baseURL(testInfo) });
  page = context.pages()[0] ?? (await context.newPage());
  await page.goto(url);
  await expect(restored(page)).toBeVisible();
  await expect(counter(page)).toHaveText(at);
  await expect(page.getByText("2 strokes")).toBeVisible();

  // Writing continues on top of the restored strokes; Undo and Clear work on them.
  await drawLines(page, 1);
  await expect(page.getByText("3 strokes")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("2 strokes")).toBeVisible();
  await page.getByRole("button", { name: "Clear" }).click();
  await expect.poll(() => draftCount(page)).toBe(0);
  await page.reload();
  await expect(counter(page)).toHaveText(at);
  await expect(restored(page)).toBeHidden();
  await context.close();
});

test("a checked answer whose response was lost isn't counted twice after a reload", async ({
  page,
  context,
}) => {
  const { email } = await startLesson(page, "Lost");
  await answerAndContinue(page);
  await expect.poll(async () => (await serverCounts(email)).attempts).toBe(1);

  // The request reaches the server, but the response never comes back; the learner reloads.
  let reached = false;
  await context.route("**/api/attempts", async (route) => {
    await route.fetch();
    reached = true;
    // No answer: the page is reloaded while waiting.
  });
  const at = (await counter(page).textContent())!;
  await writeCurrentExercise(page);
  const check = page.getByRole("button", { name: "Check" });
  if (await check.isVisible()) await check.click();
  await expect.poll(() => reached, { timeout: 15_000 }).toBe(true);
  await expect.poll(async () => (await serverCounts(email)).attempts).toBe(2);
  // The write-ahead copy is on the device, still marked as being sent.
  expect((await storeRows<{ status: string }>(page, "outbox")).map((e) => e.status)).toEqual([
    "sending",
  ]);
  await context.unroute("**/api/attempts");
  await page.reload();

  // The lesson continues after the answered exercise; nothing is asked again.
  await expect(counter(page)).not.toHaveText(at);
  // The abandoned copy is uploaded once it is stale; the server stores it once.
  await expect.poll(() => outboxCount(page), { timeout: 120_000, intervals: [2_000] }).toBe(0);
  const after = await serverCounts(email);
  expect(after).toEqual({ attempts: 2, events: 2, xp: 2 });
});

test("a server error keeps the answer on the device until it syncs", async ({ page, context }) => {
  const { email } = await startLesson(page, "Server");
  await context.route("**/api/attempts", (route) =>
    route.fulfill({ status: 503, contentType: "application/json", body: "{}" }),
  );
  // Uploads fail too, at first.
  await context.route("**/api/sync", (route) =>
    route.fulfill({ status: 503, contentType: "application/json", body: "{}" }),
  );
  await writeCurrentExercise(page);
  const check = page.getByRole("button", { name: "Check" });
  if (await check.isVisible()) await check.click();
  await expect(page.getByText("Saved on this device. It will sync")).toBeVisible({
    timeout: 20_000,
  });
  expect((await storeRows<{ status: string }>(page, "outbox")).map((e) => e.status)).toEqual([
    "pending",
  ]);
  expect((await serverCounts(email)).attempts).toBe(0);

  // A reload keeps it; once the server is back it syncs, once.
  await page.reload();
  expect(await outboxCount(page)).toBe(1);
  await context.unroute("**/api/attempts");
  await context.unroute("**/api/sync");
  // The app uploads on its own once the server answers again (on load, then every minute).
  await page.goto("/offline");
  await expect.poll(() => outboxCount(page), { timeout: 90_000, intervals: [1_000] }).toBe(0);
  expect(await serverCounts(email)).toEqual({ attempts: 1, events: 1, xp: 1 });
});

test("unfinished writing in a downloaded lesson survives a reload offline", async ({
  page,
  context,
}) => {
  await register(page, "Offline Draft", uniqueEmail("offline-draft"), throwawayPassword());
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
  await toWritingExercise(page);
  const at = (await counter(page).textContent())!;
  await drawLines(page, 2);
  await expect.poll(() => draftCount(page)).toBe(1);

  await page.reload();
  await expect(restored(page)).toBeVisible();
  await expect(page.getByText("2 strokes")).toBeVisible();
  await expect(counter(page)).toHaveText(at);

  // Checking turns it into a queued answer; the drawing is no longer a draft.
  await page.getByRole("button", { name: "Clear" }).click();
  await writeCurrentExercise(page);
  const check = page.getByRole("button", { name: "Check" });
  if (await check.isVisible()) await check.click();
  await expect(page.getByText("Saved on this device. It will sync")).toBeVisible({
    timeout: 15_000,
  });
  await expect.poll(() => draftCount(page)).toBe(0);
  await context.setOffline(false);
});

test("sign-out removes the drawing and another account never sees it", async ({ page }) => {
  await startLesson(page, "Owner");
  await toWritingExercise(page);
  await drawLines(page, 2);
  await expect.poll(() => draftCount(page)).toBe(1);

  await page.goto("/profile");
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 20_000 });
  expect(await draftCount(page)).toBe(0);

  await startLesson(page, "Other");
  await toWritingExercise(page);
  await expect(restored(page)).toBeHidden();
  await expect(page.getByText("Write with your finger, stylus or mouse.")).toBeVisible();
});

test("cleared storage starts fresh; unavailable storage still lets the learner practise", async ({
  page,
  browser,
}, testInfo) => {
  await startLesson(page, "Cleared");
  await toWritingExercise(page);
  await drawLines(page, 1);
  await expect.poll(() => draftCount(page)).toBe(1);
  // The browser cleared site data (storage pressure, the learner, a private window closing).
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open("hanziquest");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction(["drafts", "runs"], "readwrite");
          tx.objectStore("drafts").clear();
          tx.objectStore("runs").clear();
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
        };
      }),
  );
  await page.reload();
  await expect(counter(page)).toHaveText(/^1\/\d+$/);
  await expect(restored(page)).toBeHidden();

  // A browser without IndexedDB: practice works, and the learner is told nothing is kept.
  const bare = await browser.newContext({ baseURL: baseURL(testInfo) });
  await bare.addInitScript(() => {
    Object.defineProperty(window, "indexedDB", { value: undefined, configurable: true });
  });
  const p2 = await bare.newPage();
  await startLesson(p2, "No Storage");
  await toWritingExercise(p2);
  await expect(p2.getByText("This browser isn't saving unfinished writing")).toBeVisible();
  await writeCurrentExercise(p2);
  await p2.getByRole("button", { name: "Check" }).click();
  await expect(p2.getByText("Saved", { exact: false }).first()).toBeVisible({ timeout: 15_000 });
  await bare.close();
});
