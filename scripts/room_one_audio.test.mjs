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

test("Room I approved score binds the selected master, ten stems, and cabinet event accent", async () => {
  const score = await json("media-production/audio/seven-room-score.json");
  const movement = score.movements.find((candidate) => candidate.room_number === 1);
  assert.equal(movement.asset_status, "APPROVED_MASTER");
  assert.ok(!movement.timing_watermark.includes("TEMPORARY"));
  assert.equal(movement.stem_assets.length, 10);
  assert.equal(movement.one_shot_assets.length, 1);
  const assets = [movement.master_asset, ...movement.stem_assets, ...movement.one_shot_assets];
  for (const asset of assets) {
    assert.match(asset.path, /^web\/public\/media\/audio\/room-01\//);
    assert.equal(await fileHash(asset.path), asset.sha256, `${asset.asset_id} hash differs`);
  }
});

test("Room I audio receipt keeps all three submitted masters distinguishable and selects the latest supplied version", async () => {
  const receipt = await json("media-production/audio/receipts/commission-declare.json");
  assert.equal(receipt.schema, "living_ancestral_forge_audio_receipt/v1");
  assert.equal(receipt.movement_id, "commission-declare");
  assert.equal(receipt.selected_source_master.sha256, "efe72d8cc8a4b169db29afe21edd55e0255036862492b0be7efa4ecb5578b46c");
  assert.deepEqual(receipt.alternate_source_masters.map((asset) => asset.sha256), [
    "9d3ca4488a777e5f68d2f1b030eb14c951de376dd5a74f58d36b543f6312e537",
    "4c3172ea508c64db8e86fe7351ca61892b517b85a2b6beed5d825414029c8346",
  ]);
  assert.equal(receipt.source_stems_archive.sha256, "048373cd5f1475299c4e99b3eef4705917ce3369492ebebfeb4a91135cbbd1fc");
  assert.equal(receipt.source_midi_archive.sha256, "39f3ada64949be87b8c43560960e8b01a057da5c4e0b9791ac9533a4e557f37f");
  assert.equal(receipt.runtime_assets.length, 12);
});
