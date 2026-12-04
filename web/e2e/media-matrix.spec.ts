import { expect, test, type Page } from "@playwright/test";

import { FINAL_PROOFS, initialMediaCueRegistry } from "../src/lib/media/cue-registry";
import { beginCue, createPlaybackState, skipCue, type FinalProofSelection } from "../src/lib/media/playback-machine";

const RUNTIME_PROOF_LAYERS = FINAL_PROOFS.map((proof) => ({
  proof,
  path: `media/layer-${proof}.webp`,
  accessible_text: `${proof} released flora layer.`,
}));

async function openGift(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("status", { name: "Run evidence state" })).toContainText("SEALED");
  await page.getByRole("button", { name: "Open Portable Gift Forge bench" }).click();
  return page.getByRole("region", { name: "Room unlock transition" });
}

test("normal, skipped, and absent media land on the same verified gift state", async ({ page }) => {
  await page.route("**/media/**", (route) => route.abort("failed"));
  const transition = await openGift(page);
  await expect(transition).toHaveAttribute("data-room-unlocked", "true");
  await expect(transition).toContainText("Authored atlas unavailable");
  await page.getByRole("button", { name: "Skip authored cue" }).click();
  await expect(transition).toContainText("GIFT_VERIFIED");
  await expect(page.getByRole("tabpanel", { name: "Experiments" })).toBeVisible();
});

test("reduced motion uses registered still-state landing without changing evidence focus", async ({ page }) => {
  await page.route("**/media/runtime-manifest.json", (route) => route.fulfill({
    contentType: "application/json",
    body: JSON.stringify({
      schema: "living_ancestral_forge_runtime_media/v1",
      initial_preloads: [],
      assets: [{
        cue_id: "portable-gift-assembly",
        event_type: "manifest.sealed",
        accessible_event_text: "The verified flora field assembles the portable gift.",
        loading: "lazy",
        variants: [{ path: "media/reduced-atlas.webp", codec: "webp-atlas", columns: 8, rows: 12, frame_width: 1, frame_height: 1 }],
        poster: "media/reduced-a.webp",
        reduced_stills: ["media/reduced-a.webp", "media/reduced-b.webp", "media/reduced-c.webp"],
        proof_layers: RUNTIME_PROOF_LAYERS,
      }],
    }),
  }));
  await page.route("**/media/reduced-*.webp", (route) => route.fulfill({
    contentType: "image/webp",
    body: Buffer.from("UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA", "base64"),
  }));
  const transition = await openGift(page);
  const eventId = await transition.getAttribute("data-event-id");
  await expect(transition.getByRole("img", { name: /Frame 1 of 96/ })).toBeVisible();
  await page.getByRole("button", { name: "Use authored stills" }).click();
  await expect(transition).toContainText("GIFT_VERIFIED");
  await expect(transition).toContainText("cue-reduced-to-authored-stills");
  await expect(transition.getByRole("figure", { name: "Reduced-motion authored states for portable-gift-assembly" }).locator("img")).toHaveCount(3);
  await expect(transition).toHaveAttribute("data-event-id", eventId!);
});

test("slow media and one missing codec cannot delay the authoritative room unlock", async ({ page }) => {
  await page.route("**/*.webm", (route) => route.abort("failed"));
  await page.route("**/media/**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 750));
    await route.abort("timedout");
  });
  const transition = await openGift(page);
  await expect(transition).toHaveAttribute("data-room-unlocked", "true");
  await expect(transition).toContainText("MANIFEST_SEALED");
});

test("a registered authored atlas plays to its contracted end state", async ({ page }) => {
  await page.route("**/media/runtime-manifest.json", (route) => route.fulfill({
    contentType: "application/json",
    body: JSON.stringify({
      schema: "living_ancestral_forge_runtime_media/v1",
      initial_preloads: ["cabinet-wakes"],
      assets: [{
        cue_id: "cabinet-wakes",
        event_type: "run.opened",
        accessible_event_text: "The seed is etched and the verified cabinet wakes.",
        loading: "lazy",
        variants: [{ path: "media/cabinet.webp", codec: "webp-atlas", columns: 7, rows: 7, frame_width: 1, frame_height: 1 }],
        poster: "media/cabinet-poster.webp",
        reduced_stills: ["media/cabinet-a.webp", "media/cabinet-b.webp", "media/cabinet-c.webp"],
      }],
    }),
  }));
  await page.route("**/media/cabinet.webp", (route) => route.fulfill({
    contentType: "image/webp",
    body: Buffer.from("UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA", "base64"),
  }));
  await page.goto("/");
  await page.getByRole("button", { name: "Open Commission bench" }).click();
  const transition = page.getByRole("region", { name: "Room unlock transition" });
  await expect(transition.getByRole("img", { name: /Frame 1 of 48/ })).toBeVisible();
  await expect(transition).toContainText("cue-completed", { timeout: 9_000 });
  await expect(transition).toContainText("CABINET_AWAKE");
});

test("the installed Room I hero film plays its receipted presentation and wakes the cabinet", async ({ page }) => {
  const filmResponse = page.waitForResponse((response) => response.url().endsWith("/media/cabinet-wakes/hero-awakening-three-eye-v1.mp4"));
  await page.goto("/");
  await page.getByRole("button", { name: "Open Commission bench" }).click();
  const transition = page.getByRole("region", { name: "Room unlock transition" });
  const response = await filmResponse;
  expect([200, 206]).toContain(response.status());
  expect(response.headers()["content-type"]).toContain("video/mp4");
  const player = transition.getByRole("figure", { name: "AI-assisted presentation film cabinet-wakes" });
  await expect(player).toHaveAttribute("data-presentation-only", "true");
  await expect(player).toHaveAttribute("data-evidence-authority", "false");
  await expect(transition.getByLabel("Room I AI-assisted hero film")).toBeVisible();
  await expect(transition).toContainText("three-eyed hare-moth wakes with four vellum wings");
  await expect(transition).toContainText("cue-completed", { timeout: 12_000 });
  await expect(transition).toContainText("CABINET_AWAKE");
});

test("Room I falls back to its receipted authored atlas when the hero film cannot load", async ({ page }) => {
  await page.route("**/media/cabinet-wakes/hero-awakening-three-eye-v1.mp4", (route) => route.abort("failed"));
  const atlasResponse = page.waitForResponse((response) => response.url().endsWith("/media/cabinet-wakes/atlas.webp"));
  await page.goto("/");
  await page.getByRole("button", { name: "Open Commission bench" }).click();
  const transition = page.getByRole("region", { name: "Room unlock transition" });
  const response = await atlasResponse;
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("image/webp");
  const player = transition.getByRole("figure", { name: "Authored frame atlas cabinet-wakes" });
  await expect(player.getByRole("img", { name: /Frame 1 of 48/ })).toBeVisible();
  await expect(transition).toContainText("cue-completed", { timeout: 9_000 });
  await expect(player).toHaveAttribute("data-frame", "47");
  await expect(transition).toContainText("CABINET_AWAKE");
});

test("a registered atlas request failure lands through the disposable-media failure path", async ({ page }) => {
  await page.route("**/media/runtime-manifest.json", (route) => route.fulfill({
    contentType: "application/json",
    body: JSON.stringify({
      schema: "living_ancestral_forge_runtime_media/v1",
      initial_preloads: [],
      assets: [{
        cue_id: "portable-gift-assembly",
        event_type: "manifest.sealed",
        accessible_event_text: "The verified flora field assembles the portable gift.",
        loading: "lazy",
        variants: [{ path: "media/broken.webp", codec: "webp-atlas", columns: 8, rows: 12, frame_width: 320, frame_height: 180 }],
        poster: "media/poster.webp",
        reduced_stills: ["media/a.webp", "media/b.webp", "media/c.webp"],
        proof_layers: RUNTIME_PROOF_LAYERS,
      }],
    }),
  }));
  await page.route("**/media/broken.webp", (route) => route.abort("failed"));
  const transition = await openGift(page);
  await expect(transition).toContainText("cue-failed");
  await expect(transition).toContainText("GIFT_VERIFIED");
  await expect(transition.getByRole("status")).toContainText("Authored atlas unavailable");
});

test("each corrupted final proof withholds only its layer and keeps raw evidence reachable", async ({ page }) => {
  const cue = initialMediaCueRegistry.byCueId["portable-gift-assembly"];
  const all = Object.fromEntries(FINAL_PROOFS.map((proof) => [proof, true])) as unknown as FinalProofSelection;
  for (const missing of FINAL_PROOFS) {
    const token = `matrix-${missing}`;
    const state = beginCue(createPlaybackState("run-matrix"), {
      token,
      runId: "run-matrix",
      eventId: `sha256:${"a".repeat(64)}`,
      eventType: cue.event_type,
      childId: null,
      cueId: cue.cue_id,
      eventChainVerified: true,
      finalProofs: { ...all, [missing]: false },
    });
    const landed = skipCue(state, { token, runId: "run-matrix" });
    expect(landed.finaleLayers.filter((layer) => layer.released)).toHaveLength(4);
    expect(landed.finaleLayers.find((layer) => layer.proof === missing)?.released).toBe(false);
    expect(landed.completedBloom).toBe(false);
    expect(landed.authoritativeState).toBe("MANIFEST_SEALED");
  }

  await page.goto("/?tab=Evidence");
  await expect(page.getByRole("tabpanel", { name: "Evidence" })).toBeVisible();
  await expect(page.getByText("Raw verified event")).toBeVisible();
});
