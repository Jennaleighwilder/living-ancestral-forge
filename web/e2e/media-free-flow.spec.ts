import { expect, test } from "@playwright/test";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

test("a bounded fixed-strategy feed computes live, seals, replays, and exposes its public handoff", async ({ page }) => {
  test.setTimeout(80_000);
  await page.goto("/");
  await expect(page.getByRole("status", { name: "Execution mode" })).toHaveText(/VERIFIED SEED-33 REPLAY/);
  await expect(page.locator("video, audio")).toHaveCount(0);

  const form = page.getByRole("form", { name: "Feed the room" });
  await form.getByRole("textbox", { name: "Seed key" }).fill("-1");
  await form.getByRole("button", { name: "Feed the room" }).click();
  await expect(page.locator(".feed-error")).toContainText("Seed must be an integer from 0 to 4294967295.");

  await form.getByRole("textbox", { name: "Seed key" }).fill("104729");
  await form.getByRole("combobox", { name: "Ranking lens" }).selectOption("fixed");
  await form.getByRole("button", { name: "Feed the room" }).click();
  await expect(page.getByRole("status", { name: "Execution mode" })).toHaveText(/LIVE EXECUTION/);
  await expect(page.getByRole("link", { name: "Request a research walkthrough" })).toHaveCount(0);

  await expect(page.getByRole("status", { name: "Execution mode" }))
    .toHaveText(/COMPUTED LIVE · PLAYING VERIFIED TRACE/, { timeout: 65_000 });
  await expect(page.getByText("SEALED", { exact: true })).toBeVisible();
  const sealedRun = await page.getByTestId("active-run-id").textContent();
  expect(sealedRun).toMatch(/^sha256:[0-9a-f]{64}$/);

  const playback = page.getByRole("group", { name: "Verified trace playback" });
  await playback.getByRole("button", { name: "Pause presentation" }).click();
  await expect(playback.getByRole("button", { name: "Resume presentation" })).toBeVisible();
  await playback.getByRole("slider", { name: "Presentation scrubber" }).fill("40");
  await expect(page.locator(".event-ribbon .event-sequence")).toHaveText("EVENT 039");
  await expect(page.getByTestId("active-run-id")).toHaveText(sealedRun!);
  await expect(page.getByText("SEALED", { exact: true })).toBeVisible();

  await page.getByRole("tab", { name: "Trace" }).click();
  await expect(page.getByRole("region", { name: "Executed source excerpt" }).locator("pre"))
    .toContainText(/\d+: /);
  await expect(page.getByRole("region", { name: "Forward execution pulses" }))
    .toContainText("bounded opening/closing pulse records");

  const download = page.getByRole("link", { name: "Download verified Forge bundle" });
  await expect(download).toHaveAttribute("href", `/api/runs/${sealedRun}/bundle?download=1`);
  const [downloadedArchive] = await Promise.all([
    page.waitForEvent("download"),
    download.click(),
  ]);
  const downloadDirectory = await mkdtemp(join(tmpdir(), "living-forge-download-"));
  try {
    const archivePath = join(downloadDirectory, "forge-bundle.zip");
    const extractedPath = join(downloadDirectory, "extracted");
    await downloadedArchive.saveAs(archivePath);
    await execFileAsync("python3", ["-m", "zipfile", "-e", archivePath, extractedPath]);
    const repositoryRoot = resolve(process.cwd(), "..");
    const verification = await execFileAsync(
      "python3",
      ["-m", "ancestral_forge.cli", "verify-bundle", "--bundle", extractedPath],
      { env: { ...process.env, PYTHONPATH: join(repositoryRoot, "src") } },
    );
    expect(JSON.parse(verification.stdout)).toMatchObject({ errors: [], valid: true });
  } finally {
    await rm(downloadDirectory, { recursive: true, force: true });
  }
  const meeting = page.getByRole("link", { name: "Request a research walkthrough" });
  const mailto = await meeting.getAttribute("href");
  expect(mailto).toContain("mailto:Wren%40wrentech.net");
  expect(decodeURIComponent(mailto!)).toContain(`Run ID: ${sealedRun}`);
  expect(decodeURIComponent(mailto!)).toContain("Public run URL:");
  expect(decodeURIComponent(mailto!)).toContain("Supported claim:");
  expect(decodeURIComponent(mailto!)).toContain("Meeting subject:");
  await expect(page.locator('input[name="name"], input[type="email"], textarea')).toHaveCount(0);
});

test("a direct event URL restores verified context and explains a foreign event", async ({ page }) => {
  const { pythonProducedEvents } = await import("../src/lib/schemas/fixtures");
  const referenceRun = pythonProducedEvents[0].run_id;
  const requested = pythonProducedEvents[1];
  await page.goto(`/?run=${encodeURIComponent(referenceRun)}&event=${encodeURIComponent(requested.event_id)}&tab=Trace&focus=Reverse`);
  await expect(page.locator(".event-ribbon code")).toHaveText(requested.event_id);
  await expect(page.getByRole("tabpanel", { name: "Trace" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Reverse" })).toHaveAttribute("aria-pressed", "true");

  await page.goto(`/?run=${encodeURIComponent(referenceRun)}&event=${encodeURIComponent(`sha256:${"f".repeat(64)}`)}`);
  await expect(page.locator(".selection-notice")).toContainText("not in the verified run");
  await expect(page.locator(".event-ribbon code")).toHaveText(pythonProducedEvents.at(-1)!.event_id);
});

test("a declined visitor feed offers the separately labeled seed-33 replay", async ({ page }) => {
  await page.route("**/api/runs", async (route) => {
    await route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "queue unavailable" }) });
  });
  await page.goto("/");
  await page.getByRole("textbox", { name: "Seed key" }).fill("8080");
  await page.getByRole("button", { name: "Feed the room" }).click();
  await expect(page.locator(".feed-error")).toContainText("Visitor feed declined");
  await page.getByRole("button", { name: "Use verified seed-33 replay" }).click();
  await expect(page.getByRole("status", { name: "Execution mode" })).toHaveText(/VERIFIED SEED-33 REPLAY/);
  await expect(page.getByTestId("active-run-id")).toContainText("sha256:");
});
