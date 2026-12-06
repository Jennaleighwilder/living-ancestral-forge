import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);
const json = async (path) => JSON.parse(await readFile(new URL(path, root), "utf8"));

test("Room IV registers one-use key consumption as authored evidence without a presentation film", async () => {
  const runtime = await json("web/public/media/runtime-manifest.json");
  const cue = runtime.assets.find((asset) => asset.cue_id === "key-burns");
  assert.ok(cue, "key-burns runtime media must be registered");
  assert.equal(cue.event_type, "hidden.access_consumed");
  assert.equal(cue.hero_film, undefined);
  assert.equal(cue.reduced_stills.length, 3);
  assert.equal(new Set([cue.poster, ...cue.reduced_stills]).size, 4);
});

test("Room IV key-burn receipt binds 48 authored frames to the consumed key ID only", async () => {
  const receipt = await json("media-production/receipts/key-burns.json");
  assert.equal(receipt.capture.method, "authored_cut_paper");
  assert.equal(receipt.source_frames.length, 48);
  assert.deepEqual(receipt.source_frames.map((frame) => frame.frame), Array.from({ length: 48 }, (_, frame) => frame));
  assert.deepEqual(receipt.exports.map((asset) => asset.kind), [
    "motion", "poster", "reduced_still", "reduced_still", "reduced_still",
  ]);
  assert.deepEqual(receipt.evidence_mapping.evidence_refs, [
    "event:hidden.access_consumed", "field:key_id",
  ]);
});
