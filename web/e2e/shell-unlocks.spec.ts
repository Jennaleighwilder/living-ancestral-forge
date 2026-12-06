import { expect, test } from "@playwright/test";

import { pythonProducedEvents } from "../src/lib/schemas/fixtures";
import { bindMurderMirrorAnswer, openPortableGiftAperture } from "./murder-journey";

test("a verified shell opens before its authored cue and keeps the causative event selected", async ({ page }) => {
  test.setTimeout(60_000);
  const manifest = pythonProducedEvents.find((event) => event.event_type === "manifest.sealed")!;
  await page.goto("/");
  await expect(page.getByRole("status", { name: "Run evidence state" })).toContainText("SEALED");
  await openPortableGiftAperture(page);

  await expect(page.getByRole("tabpanel", { name: "Experiments" })).toBeVisible();
  const transition = page.getByRole("region", { name: "Room unlock transition" });
  await expect(transition).toHaveAttribute("data-room-unlocked", "true");
  await expect(transition).toHaveAttribute("data-event-id", manifest.event_id);
  await expect(transition).toContainText("MANIFEST_SEALED");
  await expect(transition).toContainText("sensory projection is withheld");

  await bindMurderMirrorAnswer(page, "VII");
  await page.getByRole("button", { name: "Skip authored cue" }).click();
  await expect(transition).toContainText("GIFT_VERIFIED");
  await expect(transition).toContainText("next-room-focus");
  await expect(page).toHaveURL(new RegExp(`event=${encodeURIComponent(manifest.event_id)}`));
});
