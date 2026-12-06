import { expect, test } from "@playwright/test";

test("the complete instrument exposes keyboard and screen-reader names without media", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("form", { name: "Feed the room" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Seed key" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Ranking lens" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "World" })).toBeVisible();
  await expect(page.getByRole("status", { name: "Execution mode" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Verified trace playback" })).toBeVisible();
  await expect(page.getByRole("slider", { name: "Presentation scrubber" })).toBeVisible();
  await expect(page.getByRole("tablist", { name: "Forge field book" }).getByRole("tab")).toHaveCount(5);
  await expect(page.getByRole("link", { name: "Download verified Forge bundle" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Request a research walkthrough" })).toBeVisible();
  await expect(page.getByText("No form data is stored by this handoff.")).toBeVisible();
  await expect(page.locator("video, audio")).toHaveCount(0);

  await page.getByRole("textbox", { name: "Seed key" }).focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("combobox", { name: "Ranking lens" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("combobox", { name: "World" })).toBeFocused();
});
