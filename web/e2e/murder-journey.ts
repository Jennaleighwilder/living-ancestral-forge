import { expect, type Page } from "@playwright/test";

export const MURDER_ROOMS = [
  { numeral: "I", name: "Commission", labels: [1, 2, 3, 4, 5] },
  { numeral: "II", name: "Twin Nursery", labels: [6, 7, 8, 9, 10] },
  { numeral: "III", name: "Public Corridor", labels: [11, 12, 13, 14, 15] },
  { numeral: "IV", name: "One-use Hidden Gate", labels: [16, 17, 18, 19, 20] },
  { numeral: "V", name: "Restoration Chamber", labels: [21, 22, 23, 24, 25] },
  { numeral: "VI", name: "Admission Archive", labels: [26, 27, 28, 29, 30, 31, 32] },
] as const;

export async function admitMurderRoom(page: Page, roomIndex: number): Promise<void> {
  const room = MURDER_ROOMS[roomIndex];
  const active = page.getByRole("region", { name: `Murder room ${room.numeral}: ${room.name}` });
  await expect(active).toBeVisible();
  await active.getByRole("button", { name: "Wind the 33-voice cylinder" }).click();
  for (const label of room.labels) {
    await active.getByRole("button", { name: `Turn tumbler ${label}` }).click();
  }
  const [response] = await Promise.all([
    page.waitForResponse((candidate) => candidate.url().endsWith("/attempts") && candidate.request().method() === "POST"),
    active.getByRole("button", { name: `Submit Room ${room.numeral} alignment` }).click(),
  ]);
  expect(response.status()).toBe(200);
  await expect(page.getByRole("region", { name: `Admitted Murder room ${room.numeral}: ${room.name}` }))
    .toBeVisible();
}

export async function openMurderRoomAperture(page: Page, roomIndex: number) {
  await admitMurderRoom(page, roomIndex);
  const room = MURDER_ROOMS[roomIndex];
  await page.getByRole("region", { name: `Admitted Murder room ${room.numeral}: ${room.name}` })
    .getByRole("button", { name: "Inspect receipt bench" })
    .click();
  const transition = page.getByRole("region", { name: "Room unlock transition" });
  await expect(transition).toBeVisible();
  return transition;
}

export async function openPortableGiftAperture(page: Page) {
  for (let index = 0; index < MURDER_ROOMS.length; index += 1) {
    await admitMurderRoom(page, index);
  }
  await page.getByRole("button", { name: "Open Room VII Mirror aperture" }).click();
  const transition = page.getByRole("region", { name: "Room unlock transition" });
  await expect(transition).toBeVisible();
  return transition;
}

export async function bindMurderMirrorAnswer(page: Page, numeral: string) {
  const transition = page.getByRole("region", { name: "Room unlock transition" });
  const authorize = transition.getByRole("button", { name: "Authorize Mirror observation capture" });
  if (await authorize.isVisible()) await authorize.click();
  await transition.getByLabel(`Room ${numeral} Mirror answer`).fill(
    `Room ${numeral} records a deliberate human observation that remains separate from the verified Forge verdict and signed evidence chain.`,
  );
  await transition.getByRole("button", { name: `Bind this answer to Room ${numeral}` }).click();
  await expect(transition.getByText("BOUND IN THIS SESSION", { exact: true })).toBeVisible();
  return transition;
}

export async function openMurderRoomCue(page: Page, roomIndex: number) {
  const transition = await openMurderRoomAperture(page, roomIndex);
  await bindMurderMirrorAnswer(page, MURDER_ROOMS[roomIndex].numeral);
  return transition;
}

export async function openPortableGiftCue(page: Page) {
  const transition = await openPortableGiftAperture(page);
  await bindMurderMirrorAnswer(page, "VII");
  return transition;
}
