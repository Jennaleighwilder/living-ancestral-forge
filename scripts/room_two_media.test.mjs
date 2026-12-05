import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

async function json(path) {
  return JSON.parse(await readFile(new URL(path, root), "utf8"));
}

async function fileHash(path) {
  return createHash("sha256").update(await readFile(new URL(path, root))).digest("hex");
}

test("Room II registers separate authored evidence motion and presentation-only film", async () => {
  const runtime = await json("web/public/media/runtime-manifest.json");
  const room = runtime.assets.find((asset) => asset.cue_id === "twin-inspection");
  assert.ok(room, "Room II runtime media must be registered");
  assert.equal(room.event_type, "children.ranked");
  assert.equal(room.hero_film.presentation_only, true);
  assert.equal(room.hero_film.evidence_authority, false);
  assert.notEqual(room.variants[0].path, room.hero_film.path);
  assert.equal(new Set([room.poster, ...room.reduced_stills]).size, 4);
});

test("Room II authored receipt binds all 48 source frames and five runtime exports", async () => {
  const receipt = await json("media-production/receipts/twin-inspection.json");
  assert.equal(receipt.source_frames.length, 48);
  assert.deepEqual(receipt.source_frames.map((frame) => frame.frame), Array.from({ length: 48 }, (_, frame) => frame));
  assert.deepEqual(receipt.exports.map((asset) => asset.kind), [
    "motion", "poster", "reduced_still", "reduced_still", "reduced_still",
  ]);
});

test("Room II approved score assets are browser-playable and hash-bound", async () => {
  const score = await json("media-production/audio/seven-room-score.json");
  const movement = score.movements.find((candidate) => candidate.room_number === 2);
  assert.equal(movement.asset_status, "APPROVED_MASTER");
  assert.ok(!movement.timing_watermark.includes("TEMPORARY"));
  const assets = [movement.master_asset, ...movement.stem_assets, ...movement.one_shot_assets];
  assert.ok(assets.length >= 11, "master, nine stems, and one event accent must be bound");
  for (const asset of assets) {
    assert.match(asset.path, /^web\/public\/media\/audio\//);
    assert.equal(await fileHash(asset.path), asset.sha256, `${asset.asset_id} hash differs`);
  }
});

test("Room II audio receipt preserves source custody separately from runtime derivatives", async () => {
  const receipt = await json("media-production/audio/receipts/twin-nursery-match.json");
  assert.equal(receipt.schema, "living_ancestral_forge_audio_receipt/v1");
  assert.equal(receipt.movement_id, "twin-nursery-match");
  assert.equal(receipt.source_master.sha256, "502e31c3657f8692c9d1d1fa8610e6d2a433592bf198fdea90b4a0fad65242eb");
  assert.equal(receipt.source_stems_archive.sha256, "875b4ca7580b05f4a654ae7dbe8748e0b2694ff0e9cdf19a260e44a44316ccba");
  assert.equal(receipt.source_midi_archive.sha256, "dd6093a075075c3d2da718cc03aad7987dc9f24107486e5483a7fc64c23e3ed2");
  assert.equal(receipt.runtime_assets.length, 11);
});
