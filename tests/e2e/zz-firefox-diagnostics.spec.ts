/**
 * TEMPORARY M20 diagnostics (draft PR only; never to be merged). Isolates why Firefox fails
 * accessibility.spec (page crash after onboarding Continue) and offline-progress.spec. Each
 * variant reports its outcome as a log line instead of failing, so one CI run answers all.
 */
import AxeBuilder from "@axe-core/playwright";
import { test, type Browser, type Page } from "@playwright/test";
import { completeOnboarding, register, throwawayPassword, uniqueEmail } from "./helpers";

test.describe.configure({ timeout: 300_000 });

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const PUBLIC = [
  "/",
  "/login",
  "/register",
  "/reset-password?token=expired",
  "/privacy",
  "/terms",
  "/beta-guide",
];

async function fresh(browser: Browser, reduce: boolean) {
  const context = await browser.newContext({ baseURL: "http://localhost:3100" });
  const page = await context.newPage();
  if (reduce) await page.emulateMedia({ reducedMotion: "reduce" });
  let crashed = false;
  page.on("crash", () => (crashed = true));
  return { context, page, crashed: () => crashed };
}

async function variant(
  browser: Browser,
  name: string,
  opts: { reduce: boolean; axePublic: boolean; axeOnboarding: boolean; reload: boolean },
) {
  const { context, page, crashed } = await fresh(browser, opts.reduce);
  let outcome = "PASS";
  try {
    if (opts.axePublic)
      for (const p of PUBLIC) {
        await page.goto(p);
        await page.waitForLoadState("networkidle");
        await new AxeBuilder({ page }).withTags(TAGS).analyze();
      }
    await register(page, "FF Diag", uniqueEmail(`ffdiag-${name}`), throwawayPassword());
    await page.waitForURL(/\/onboarding$/, { timeout: 20_000 });
    await page.waitForLoadState("networkidle");
    if (opts.axeOnboarding) await new AxeBuilder({ page }).withTags(TAGS).analyze();
    if (opts.reload) await page.reload();
    await completeOnboarding(page);
  } catch (e) {
    outcome = `FAIL (${crashed() ? "page crashed" : (e as Error).message.split("\n")[0]})`;
  }
  console.log(`FFDIAG ${name}: ${outcome}  ${JSON.stringify(opts)}`);
  await context.close().catch(() => undefined);
}

test("FFDIAG onboarding crash isolation", async ({ browser }, info) => {
  test.skip(info.project.name !== "firefox", "Firefox only");
  await variant(browser, "A-axe-onboarding-reduce", {
    reduce: true,
    axePublic: true,
    axeOnboarding: true,
    reload: false,
  });
  await variant(browser, "B-axe-public-only-reduce", {
    reduce: true,
    axePublic: true,
    axeOnboarding: false,
    reload: false,
  });
  await variant(browser, "C-axe-onboarding-then-reload", {
    reduce: true,
    axePublic: true,
    axeOnboarding: true,
    reload: true,
  });
  await variant(browser, "D-axe-onboarding-no-reduce", {
    reduce: false,
    axePublic: true,
    axeOnboarding: true,
    reload: false,
  });
  await variant(browser, "E-axe-onboarding-only", {
    reduce: true,
    axePublic: false,
    axeOnboarding: true,
    reload: false,
  });
});

async function swState(page: Page) {
  return page.evaluate(async () => ({
    controller: Boolean(navigator.serviceWorker.controller),
    registrations: (await navigator.serviceWorker.getRegistrations()).map((r) => ({
      active: r.active?.state ?? null,
      scope: r.scope,
    })),
    caches: await caches.keys(),
    offlineCached: Boolean(await caches.match("/offline")),
  }));
}

test("FFDIAG offline navigation", async ({ page, context }, info) => {
  test.skip(info.project.name !== "firefox", "Firefox only");
  await register(page, "FF Offline", uniqueEmail("ffdiag-offline"), throwawayPassword());
  await completeOnboarding(page);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  console.log(`FFDIAG offline sw-after-ready: ${JSON.stringify(await swState(page))}`);
  await page.reload();
  console.log(`FFDIAG offline sw-after-reload: ${JSON.stringify(await swState(page))}`);
  await context.setOffline(true);
  let nav = "ok";
  try {
    await page.goto("/learn", { timeout: 15_000 });
  } catch (e) {
    nav = `goto threw: ${(e as Error).message.split("\n")[0]}`;
  }
  const seen = await page
    .evaluate(() => ({
      url: location.href,
      title: document.title,
      h1: document.querySelector("h1")?.textContent ?? null,
    }))
    .catch((e: Error) => ({ error: e.message.split("\n")[0] }));
  console.log(`FFDIAG offline after-goto: nav=${nav} page=${JSON.stringify(seen)}`);
  const fetchOffline = await page
    .evaluate(async () => {
      try {
        const r = await fetch("/learn", { mode: "navigate" as RequestMode });
        return `fetch status ${r.status}`;
      } catch (e) {
        return `fetch threw ${(e as Error).message}`;
      }
    })
    .catch((e: Error) => `evaluate threw ${e.message.split("\n")[0]}`);
  console.log(`FFDIAG offline in-page fetch: ${fetchOffline}`);
});
