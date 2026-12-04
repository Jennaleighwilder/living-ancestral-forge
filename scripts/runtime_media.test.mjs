import assert from "node:assert/strict";
import test from "node:test";

async function runtimeMediaModule() {
  const loaded = await import("./runtime_media.mjs").catch(() => null);
  assert.ok(loaded, "runtime media helper must exist");
  return loaded;
}

test("runtime budget paths include the presentation film and its poster", async () => {
  const { runtimeAssetPaths } = await runtimeMediaModule();
  const paths = runtimeAssetPaths({
    variants: [{ path: "media/cue/atlas.webp" }],
    hero_film: {
      path: "media/cue/hero.mp4",
      poster: "media/cue/hero.webp",
    },
    poster: "media/cue/poster.webp",
    reduced_stills: ["media/cue/a.webp", "media/cue/b.webp", "media/cue/c.webp"],
    proof_layers: [],
  });
  assert.deepEqual(paths, [
    "media/cue/atlas.webp",
    "media/cue/hero.mp4",
    "media/cue/hero.webp",
    "media/cue/poster.webp",
    "media/cue/a.webp",
    "media/cue/b.webp",
    "media/cue/c.webp",
  ]);
});

test("runtime registration rejects a presentation film that differs from its receipt", async () => {
  const { validateHeroFilmRegistration } = await runtimeMediaModule();
  const asset = {
    cue_id: "cabinet-wakes",
    event_type: "run.opened",
    hero_film: {
      path: "media/cabinet-wakes/hero.mp4",
      codec: "h264",
      poster: "media/cabinet-wakes/hero.webp",
      receipt: "media-production/presentation-receipts/cabinet-wakes.json",
      presentation_only: true,
      evidence_authority: false,
    },
  };
  const receipt = {
    cue_id: "cabinet-wakes",
    event_type: "run.opened",
    presentation_only: true,
    evidence_authority: false,
    export: { path: "web/public/media/cabinet-wakes/different.mp4" },
    poster: { path: "web/public/media/cabinet-wakes/hero.webp" },
  };
  assert.match(validateHeroFilmRegistration(asset, receipt).join("; "), /film path differs/);
});
