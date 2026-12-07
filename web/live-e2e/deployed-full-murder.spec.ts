import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

import { expect, test, type Page, type TestInfo } from "@playwright/test";

import { MURDER_ROOMS } from "../e2e/murder-journey";

async function attachJson(testInfo: TestInfo, name: string, value: unknown): Promise<void> {
  await testInfo.attach(name, {
    body: Buffer.from(`${JSON.stringify(value, null, 2)}\n`, "utf8"),
    contentType: "application/json",
  });
}

async function bindMirrorAnswer(page: Page, numeral: string, room: number): Promise<void> {
  const transition = page.getByRole("region", { name: "Room unlock transition" });
  await expect(transition).toBeVisible();
  const authorize = transition.getByRole("button", { name: "Authorize Mirror observation capture" });
  if (await authorize.isVisible()) await authorize.click();
  await transition.getByLabel(`Room ${numeral} Mirror answer`).fill(
    `Room ${room} records a deliberate human observation that remains separate from the verified Forge verdict and signed evidence chain.`,
  );
  await transition.getByRole("button", { name: `Bind this answer to Room ${numeral}` }).click();
  await expect(transition.getByText("BOUND IN THIS SESSION", { exact: true })).toBeVisible();
  const skip = transition.getByRole("button", { name: "Skip authored cue" });
  if (await skip.isVisible()) await skip.click();
  await transition.getByRole("button", { name: "Enter verified room" }).click();
  await page.getByRole("tab", { name: "Room" }).click();
}

test("the protected deployment completes Full Murder and attempts the dual-custody gift", async ({ page }, testInfo) => {
  const roomReceipts: unknown[] = [];
  await page.goto("/");
  await expect(page.getByRole("status", { name: "Execution mode" })).toHaveText(/VERIFIED SEED-33 REPLAY/u);

  for (const [index, room] of MURDER_ROOMS.entries()) {
    const region = page.getByRole("region", { name: `Murder room ${room.numeral}: ${room.name}` });
    await expect(region).toBeVisible();
    await region.getByRole("button", { name: "Wind the 33-voice cylinder" }).click();
    for (const label of room.labels) {
      await region.getByRole("button", { name: `Turn tumbler ${label}` }).click();
    }
    const [response] = await Promise.all([
      page.waitForResponse((candidate) => candidate.url().endsWith("/attempts") && candidate.request().method() === "POST"),
      region.getByRole("button", { name: `Submit Room ${room.numeral} alignment` }).click(),
    ]);
    expect(response.status()).toBe(200);
    const body = await response.json() as {
      receipt: { room: number; outcome: string; receipt_id: string; signature: string };
    };
    expect(body.receipt).toMatchObject({ room: index + 1, outcome: "ADMITTED" });
    expect(body.receipt.receipt_id).toMatch(/^sha256:[0-9a-f]{64}$/u);
    expect(body.receipt.signature).toMatch(/^[0-9a-f]{128}$/u);
    roomReceipts.push(body.receipt);
    const admitted = page.getByRole("region", { name: `Admitted Murder room ${room.numeral}: ${room.name}` });
    await expect(admitted).toBeVisible();
    await admitted.getByRole("button", { name: "Inspect receipt bench" }).click();
    await bindMirrorAnswer(page, room.numeral, index + 1);
  }
  await attachJson(testInfo, "six-signed-room-receipts", roomReceipts);

  await page.getByRole("button", { name: "Open Room VII Mirror aperture" }).click();
  await bindMirrorAnswer(page, "VII", 7);
  await expect(page.getByRole("heading", { name: "The Mirror dossier belongs to this run." })).toBeVisible();
  await page.getByLabel("Include my seven verbatim answers").check();
  await page.getByLabel("Include the seven derived Mirror reflections").check();
  const [reflectionResponse] = await Promise.all([
    page.waitForResponse((candidate) => candidate.url().endsWith("/api/mirror/reflections") && candidate.request().method() === "POST"),
    page.getByRole("button", { name: "Generate seven Mirror reflections" }).click(),
  ]);
  const reflectionBody = await reflectionResponse.json();
  await attachJson(testInfo, "seven-room-mirror-reflections", reflectionBody);
  expect(reflectionResponse.status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Seven-room Mirror read" })).toBeVisible();

  await page.getByLabel("Authorize this dossier for AI-to-AI handoff").check();
  const [presealResponse] = await Promise.all([
    page.waitForResponse((candidate) => candidate.url().endsWith("/api/mirror_runtime") && candidate.request().method() === "POST"),
    page.getByRole("button", { name: "Seal descendant-only .wren-gift" }).click(),
  ]);
  if (!presealResponse.ok()) {
    const presealFailure = await presealResponse.json();
    await attachJson(testInfo, "mirror-preseal-failure", presealFailure);
    throw new Error(`Mirror preseal was withheld with HTTP ${presealResponse.status()}: ${JSON.stringify(presealFailure)}`);
  }
  const presealLink = page.getByRole("link", { name: "Download .wren-gift" });
  await expect(presealLink).toBeVisible({ timeout: 180_000 });
  const presealDownloadPromise = page.waitForEvent("download");
  await presealLink.click();
  const presealDownload = await presealDownloadPromise;
  const presealPath = testInfo.outputPath(presealDownload.suggestedFilename());
  await presealDownload.saveAs(presealPath);
  const presealBytes = await readFile(presealPath);
  const presealSha256 = `sha256:${createHash("sha256").update(presealBytes).digest("hex")}`;
  await attachJson(testInfo, "mirror-preseal-download", {
    filename: presealDownload.suggestedFilename(),
    byteCount: presealBytes.byteLength,
    sha256: presealSha256,
  });
  await expect(presealLink.locator("xpath=following-sibling::code")).toHaveText(presealSha256);

  await page.getByRole("tab", { name: "Room" }).click();
  const conduct = page.getByRole("button", { name: "Conduct the sealed chain" });
  await expect(conduct).toBeEnabled();
  const [conductResponse] = await Promise.all([
    page.waitForResponse((candidate) => candidate.url().endsWith("/conduct") && candidate.request().method() === "POST"),
    conduct.click(),
  ]);
  const conductBody = await conductResponse.json();
  await attachJson(testInfo, "gate-33-conductor-receipt", conductBody);
  expect(conductResponse.status()).toBe(200);
  expect(conductBody.receipt).toMatchObject({ verdict: "HARMONY" });
  expect(conductBody.session).toMatchObject({ state: "SEALED" });

  const assemble = page.getByRole("button", { name: "Assemble the final .wren-gift" });
  await expect(assemble).toBeVisible();
  const [artifactResponse] = await Promise.all([
    page.waitForResponse((candidate) => candidate.url().includes("/artifact") && candidate.request().method() === "POST"),
    assemble.click(),
  ]);
  const artifactStatus = artifactResponse.status();
  if (artifactStatus !== 200) {
    const artifactFailure = await artifactResponse.json();
    await attachJson(testInfo, "final-artifact-custody-failure", artifactFailure);
    throw new Error(`final dual-custody artifact was withheld with HTTP ${artifactStatus}: ${JSON.stringify(artifactFailure)}`);
  }

  const artifactHeart = page.getByRole("region", { name: "Sealed Murder artifact heart" });
  const finalLink = artifactHeart.getByRole("link", { name: /^Download [A-Za-z0-9._-]+\.wren-gift$/u });
  await expect(finalLink).toBeVisible();
  const finalDownloadPromise = page.waitForEvent("download");
  await finalLink.click();
  const finalDownload = await finalDownloadPromise;
  const finalPath = testInfo.outputPath(finalDownload.suggestedFilename());
  await finalDownload.saveAs(finalPath);
  const finalBytes = await readFile(finalPath);
  await attachJson(testInfo, "final-dual-custody-download", {
    filename: finalDownload.suggestedFilename(),
    byteCount: finalBytes.byteLength,
    sha256: `sha256:${createHash("sha256").update(finalBytes).digest("hex")}`,
    custody: artifactResponse.headers()["x-helix-custody"],
    custodyReceipt: artifactResponse.headers()["x-helix-receipt-id"],
  });
  expect(artifactResponse.headers()["x-helix-custody"]).toBe("dual");
});
