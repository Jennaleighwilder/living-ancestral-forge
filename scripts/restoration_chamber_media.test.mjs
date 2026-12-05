import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);
const json = async (path) => JSON.parse(await readFile(new URL(path, root), "utf8"));

test("Room V registers chamber restoration without inventing an AI hero film", async () => {
  const runtime = await json("web/public/media/runtime-manifest.json");
  const cue = runtime.assets.find((asset) => asset.cue_id === "chamber-restored");
  assert.ok(cue, "chamber-restored runtime media must be registered");
  assert.equal(cue.event_type, "rollback.restored");
  assert.equal(cue.hero_film, undefined);
  assert.equal(cue.reduced_stills.length, 3);
  assert.equal(new Set([cue.poster, ...cue.reduced_stills]).size, 4);
});
test("Room V restoration receipt binds 60 source frames and exact rollback evidence", async () => {
  const receipt = await json("media-production/receipts/chamber-restored.json");
  assert.equal(receipt.capture.method, "authored_cut_paper");
  assert.equal(receipt.source_frames.length, 60);
  assert.deepEqual(receipt.exports.map((asset) => asset.kind), [
    "motion", "poster", "reduced_still", "reduced_still", "reduced_still",
  ]);
  assert.deepEqual(receipt.evidence_mapping.evidence_refs, [
    "event:rollback.restored", "field:before_sha256", "field:after_sha256",
  ]);
});
