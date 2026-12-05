/**
 * Today's plan and weekly challenges on Home (V3 E/F): a new learner sees the first lesson as
 * the next step, challenges without rewards, and the page has no axe violations.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { completeOnboarding, register, throwawayPassword, uniqueEmail } from "./helpers";

test("a new learner's Home shows today's plan and reward-free weekly challenges", async ({
  page,
}, info) => {
  await register(page, "Plan Learner", uniqueEmail(info.project.name), throwawayPassword());
  await completeOnboarding(page);
  await page.goto("/home");

  const plan = page.getByRole("list", { name: "Today's plan" });
  await expect(plan).toBeVisible();
  await expect(plan.getByRole("link", { name: /^Lesson: / })).toBeVisible();
  await expect(plan).toContainText("Reach your daily XP goal");

  const week = page.getByRole("region", { name: "This week" });
  await expect(week).toContainText("no XP or rewards");
  await expect(week).toContainText("0/3 days");

  await plan.getByRole("link", { name: /^Lesson: / }).click();
  await expect(page).toHaveURL(/\/learn\/[^/]+$/);

  await page.goto("/home");
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(results.violations).toEqual([]);
});
