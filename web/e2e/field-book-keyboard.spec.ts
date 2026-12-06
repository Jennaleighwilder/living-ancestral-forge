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
  await expect(page.getByRole("region", { name: "Murder Lock Russian-doll cabinet" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Murder room I: Commission" })).toBeVisible();
  await expect(page.getByRole("region", { name: /Murder room II:/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Wind the 33-voice cylinder" })).toBeVisible();

  for (const name of ["Trace", "Evidence", "Experiments", "Specimen"]) {
    await page.getByRole("tab", { name }).click();
    await expect(page.getByRole("tabpanel", { name })).toBeVisible();
  }
});
