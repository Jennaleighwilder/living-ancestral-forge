import { expect, test } from "@playwright/test";

test("seed-33 field book remains complete without media and follows keyboard tab order", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("SEALED", { exact: true })).toBeVisible();
  await expect(page.locator("video, audio")).toHaveCount(0);

  const tabs = page.getByRole("tablist", { name: "Forge field book" }).getByRole("tab");
  await expect(tabs).toHaveCount(5);
  await tabs.first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(tabs.nth(1)).toBeFocused();
  await page.keyboard.press("End");
  await expect(tabs.nth(4)).toBeFocused();

  await tabs.first().click();
  await expect(page.getByRole("article", { name: /proof shell/i })).toHaveCount(7);
  for (const verb of ["declare", "match", "test", "generalize", "restore", "admit", "transfer"]) {
    await expect(page.locator(`[data-research-verb="${verb}"]`)).toBeVisible();
  }

  for (const name of ["Trace", "Evidence", "Experiments", "Specimen"]) {
    await page.getByRole("tab", { name }).click();
    await expect(page.getByRole("tabpanel", { name })).toBeVisible();
  }
});
