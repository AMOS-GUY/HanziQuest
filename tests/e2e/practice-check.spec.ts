/**
 * Practice checks (V3 D): reachable from the practice hub, honest about what they are, gated
 * until the learner has learned enough characters, and accessible.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { completeOnboarding, register, throwawayPassword, uniqueEmail } from "./helpers";

test("a new learner can find practice checks, which are clearly not an exam", async ({
  page,
}, info) => {
  await register(page, "Check Learner", uniqueEmail(info.project.name), throwawayPassword());
  await completeOnboarding(page);
  await page.goto("/practice");
  await page.getByRole("link", { name: "Take a check" }).click();
  await expect(page).toHaveURL(/\/checks$/);
  await expect(page.getByRole("heading", { level: 1, name: "Practice checks" })).toBeVisible();
  await expect(page.getByText(/not an HSK exam or a mock exam/)).toBeVisible();
  await expect(page.getByText("Finish a lesson first")).toBeVisible();
  await expect(page.getByRole("button", { name: "Start a check" })).toHaveCount(0);
  await expect(page.getByText("No checks yet.")).toBeVisible();
  // Someone else's (or a made-up) check id is simply not found.
  // (The learner layout streams, so the HTTP status is 200; the not-found page is what counts.)
  await page.goto("/checks/not-a-real-check");
  await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();

  await page.goto("/checks");
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(results.violations).toEqual([]);
});
