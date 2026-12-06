import { expect, test } from "@playwright/test";

import { openMurderRoomCue } from "./murder-journey";

test("desktop and mobile shell choreography retain the selected event and semantic status marks", async ({ browser }) => {
  test.setTimeout(60_000);
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    await page.goto("/");
    const world = page.getByRole("region", { name: "Verified living world" });
    await expect(world).toBeVisible();
    await world.locator("details.creature-workings > summary").click();
    await expect(world.getByRole("region", { name: "Custodian beetles" })).toBeVisible();
    await expect(world.getByRole("region", { name: "Scribe moth" })).toBeVisible();
    await expect(world.getByRole("region", { name: "Hidden-gate warden" })).toBeVisible();
    await expect(world.getByRole("region", { name: "Threadkeeper" })).toBeVisible();
    await expect(world.getByRole("img", { name: /candidate/ }).first()).toBeVisible();
    await expect(page.getByTestId("scar-notch").first()).toBeVisible();
    await expect(page.getByTestId("gold-thread").first()).toBeVisible();
    const transition = await openMurderRoomCue(page, 0);
    const eventId = await transition.getAttribute("data-event-id");
    await page.getByRole("button", { name: "Skip authored cue" }).click();
    await page.getByRole("button", { name: "Enter verified room" }).click();
    await page.getByRole("tab", { name: "Trace" }).click();
    await expect(page.locator(".event-ribbon code")).toHaveText(eventId!);
    await expect(page.getByRole("region", { name: "Executed source excerpt" })).toBeVisible();
    await context.close();
  }
});

test("a selected SCAR mark never visually changes into the separate GOLD lineage mark", async ({ page }) => {
  await page.goto("/");
  const scar = page.locator(".candidate-mark.scar").first();
  const gold = page.locator(".candidate-mark.gold").first();
  await expect(scar.getByTestId("scar-notch")).toBeVisible();
  await expect(gold.getByTestId("gold-thread")).toBeVisible();
  const scarId = await scar.locator("code").textContent();
  const goldId = await gold.locator("code").textContent();
  expect(scarId).not.toBe(goldId);
  await expect(scar).not.toContainText("GOLD");
  await expect(gold).not.toContainText("SCAR");
});
