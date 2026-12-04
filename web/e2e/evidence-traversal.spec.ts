import { expect, test } from "@playwright/test";

test("a creature event traverses receipt, source, controls, and specimen without losing selection", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("SEALED", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: /Inspect evidence for child-/ }).first().click();
  await expect(page.getByRole("tabpanel", { name: "Evidence" })).toBeVisible();
  const selectedEvent = await page.locator(".event-ribbon code").textContent();
  expect(selectedEvent).toMatch(/^sha256:[0-9a-f]{64}$/);
  await expect(page.getByRole("heading", { name: "Chained receipt" })).toBeVisible();
  await expect(page.getByText("Raw chained receipt")).toBeVisible();

  await page.getByRole("button", { name: "Open executed source" }).click();
  await expect(page.getByRole("heading", { name: "Trace observatory" })).toBeVisible();
  await expect(page.getByText("Selected source")).toBeVisible();

  await page.getByRole("button", { name: "Compare strategies" }).click();
  await expect(page.getByRole("heading", { name: "Experiments" })).toBeVisible();
  await expect(page.getByText("fixed", { exact: true })).toBeVisible();
  await expect(page.getByText("random", { exact: true })).toBeVisible();
  await expect(page.getByText("lineage", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Open portable specimen" }).click();
  await expect(page.getByRole("heading", { name: "Specimen" })).toBeVisible();
  await expect(page.getByText("Replay checksum")).toBeVisible();

  await page.getByRole("button", { name: "Return to room" }).click();
  await expect(page.getByRole("tabpanel", { name: "Room" })).toBeVisible();
  await expect(page.locator(".event-ribbon code")).toHaveText(selectedEvent!);
});
