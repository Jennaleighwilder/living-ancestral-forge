import { expect, test } from "@playwright/test";

test("autoplay denial, enable, and mute never change the verified run or event", async ({ page }) => {
  await page.goto("/");
  const runId = await page.getByTestId("active-run-id").textContent();
  const eventId = await page.locator(".event-ribbon code").textContent();
  const controls = page.getByRole("region", { name: "Presentation audio controls" });
  await expect(controls).toContainText("Autoplay denied");
  await controls.getByRole("button", { name: "Enable authored score" }).click();
  await expect(controls).toContainText("approved room master is not installed");
  await controls.getByRole("button", { name: "Mute authored score" }).click();
  await expect(controls).toContainText("Score muted; evidence and room state are unchanged.");
  await expect(page.getByTestId("active-run-id")).toHaveText(runId!);
  await expect(page.locator(".event-ribbon code")).toHaveText(eventId!);
  await expect(page.locator("audio, video")).toHaveCount(0);
});

test("keyboard and screen-reader paths expose fallback, proof layers, and reduced-motion landing", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open Portable Gift Forge bench" }).focus();
  await page.keyboard.press("Enter");
  const transition = page.getByRole("region", { name: "Room unlock transition" });
  await expect(transition.getByRole("status")).toContainText("Authored atlas unavailable");
  await expect(transition.getByRole("list", { name: "Finale proof layers" }).getByRole("listitem")).toHaveCount(5);
  await page.getByRole("button", { name: "Use authored stills" }).focus();
  await page.keyboard.press("Enter");
  await expect(transition).toContainText("GIFT_VERIFIED");
  await expect(transition).toContainText("cue-reduced-to-authored-stills");
});
