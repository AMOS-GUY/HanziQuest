/**
 * Pronunciation (V3 C): tone shapes on the character page; the page works without any voice.
 */
import { expect, test } from "@playwright/test";
import { completeOnboarding, register, throwawayPassword, uniqueEmail } from "./helpers";

test("the character page shows tone shapes and never needs audio", async ({ page }, info) => {
  await register(page, "Tone Learner", uniqueEmail(info.project.name), throwawayPassword());
  await completeOnboarding(page);
  await page.goto("/characters/你");
  const tones = page.getByRole("list", { name: "Tones" });
  await expect(tones).toContainText("nǐ");
  await expect(tones).toContainText("third tone");
  // Writing practice is still one click away, voice or not.
  await expect(page.getByRole("link", { name: "Practise writing" })).toBeVisible();
  // Any Listen button that appears is labelled as the device's voice, not a recording.
  const listen = page.getByRole("button", { name: /^Listen to / });
  if (await listen.count()) await expect(page.getByText(/computer voice/)).toBeVisible();
});
