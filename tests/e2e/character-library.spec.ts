/**
 * Character library (sprint batch C): search, filters, the character page's writing history,
 * accessibility, and the six-item bottom navigation fitting a small phone.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import {
  completeOnboarding,
  register,
  throwawayPassword,
  uniqueEmail,
  writeOnCanvas,
} from "./helpers";

test.describe.configure({ timeout: 120_000 });

test("search, filter and open a character with an empty history", async ({ page }, info) => {
  await register(page, "Library Learner", uniqueEmail(info.project.name), throwawayPassword());
  await completeOnboarding(page);

  await page.goto("/characters");
  await expect(page.getByRole("heading", { name: "Characters", level: 1 })).toBeVisible();
  const cards = page.getByRole("list").locator("a[href^='/characters/']");
  await expect(cards.first()).toBeVisible();

  await page.getByLabel("Search characters").fill("hao3");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page).toHaveURL(/q=hao3/);
  await expect(page.locator("a[href='/characters/%E5%A5%BD']")).toBeVisible();

  await page.getByRole("link", { name: "Needs work" }).click();
  await expect(page).toHaveURL(/filter=needs-work/);
  await expect(page.getByText("No character needs extra work right now.")).toBeVisible();
  await page.getByRole("link", { name: "Show all characters" }).click();
  await expect(page).toHaveURL(/\/characters$/);

  // Nothing needs work yet: the practice round sends the learner back to the filter.
  await page.goto("/practice/weak");
  await expect(page).toHaveURL(/\/characters\?filter=needs-work$/);

  await page.goto("/characters");
  await page.locator("a[href='/characters/%E4%BD%A0']").click();
  await expect(page.getByRole("heading", { name: "Your writing" })).toBeVisible();
  await expect(page.getByText("Not practised yet")).toBeVisible();

  await page.goto("/characters");
  await page
    .getByRole("navigation", { name: "Library" })
    .getByRole("link", { name: "Words" })
    .click();
  await expect(page.getByRole("heading", { name: "Words", level: 1 })).toBeVisible();
  await page.getByLabel("Search words").fill("ni hao");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.getByRole("list", { name: "Words" }).getByText("你好").first()).toBeVisible();

  await page.goto("/characters");
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(results.violations.map((v) => v.id)).toEqual([]);
});

test("the bottom navigation fits a 360 px phone", async ({ page }, info) => {
  test.skip(!info.project.use.isMobile, "Mobile navigation only");
  await page.setViewportSize({ width: 360, height: 740 });
  await register(page, "Nav Learner", uniqueEmail(info.project.name), throwawayPassword());
  await completeOnboarding(page);
  await page.goto("/home");
  const nav = page.getByRole("navigation", { name: "Main" }).last();
  await expect(nav.getByRole("link", { name: "Characters" })).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
  for (const link of await nav.getByRole("link").all()) {
    const box = (await link.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(361);
  }
});

test("save a word and find it under Saved", async ({ page }, info) => {
  await register(page, "Saver", uniqueEmail(info.project.name), throwawayPassword());
  await completeOnboarding(page);
  await page.goto("/vocabulary?saved=1");
  await expect(page.getByText("No saved words yet")).toBeVisible();

  await page.goto("/vocabulary");
  const first = page.getByRole("list", { name: "Words" }).getByRole("link").first();
  const href = await first.getAttribute("href");
  await first.click();
  await expect(page).toHaveURL(href!);
  await page.getByRole("button", { name: "Save word" }).click();
  await expect(page.getByRole("button", { name: "Remove from saved" })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("button", { name: "Remove from saved" })).toBeVisible();
  await page.goto("/vocabulary?saved=1");
  const saved = page.getByRole("list", { name: "Words" }).getByRole("link");
  await expect(saved).toHaveCount(1);
  await expect(saved.first()).toHaveAttribute("href", href!);
  await expect(page.getByRole("link", { name: "Saved (1)" })).toBeVisible();

  await saved.first().click();
  await page.getByRole("button", { name: "Remove from saved" }).click();
  await expect(page.getByRole("button", { name: "Save word" })).toBeVisible();
  await page.goto("/vocabulary?saved=1");
  await expect(page.getByText("No saved words yet")).toBeVisible();
});

test("a missed character shows up on Home and starts a practice round", async ({ page }, info) => {
  await register(page, "Weak Learner", uniqueEmail(info.project.name), throwawayPassword());
  await completeOnboarding(page);

  // Write 我 where 你 was asked: a failed recall.
  await page.goto("/practice/character/你");
  await page.getByRole("button", { name: "Skip" }).click();
  await expect(page.getByRole("img", { name: /Writing area/ })).toBeVisible();
  await writeOnCanvas(page, "我");
  await page.getByRole("button", { name: "Check" }).click();
  await expect(page.getByRole("group", { name: "Result" })).toBeVisible();
  await page.waitForLoadState("networkidle");

  // Skip the rest of the round: the summary lists the missed character (V3 A).
  for (let i = 0; i < 10; i++) {
    const finish = page.getByRole("button", { name: /^(Continue|Finish)$/ });
    const done = page.getByRole("list", { name: "Characters missed this round" });
    if (await done.isVisible()) break;
    if (await finish.isVisible()) {
      await finish.click();
      continue;
    }
    const skip = page.getByRole("button", { name: "Skip" });
    if (await skip.isVisible()) await skip.click();
  }
  await expect(page.getByRole("list", { name: "Characters missed this round" })).toContainText(
    "你",
  );

  await expect(async () => {
    await page.goto("/home");
    await expect(page.getByRole("list", { name: "Characters that need work" })).toContainText(
      "你",
      {
        timeout: 2_000,
      },
    );
  }).toPass({ timeout: 20_000 });
  await page.getByRole("link", { name: "Practise these" }).click();
  await expect(page).toHaveURL(/\/practice\/weak$/);
  await expect(page.getByRole("img", { name: /Writing area/ })).toBeVisible();
});
