import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);
const json = async (path) => JSON.parse(await readFile(new URL(path, root), "utf8"));

test("Room VI registers the PREPARED scribe cue without inventing an AI hero film", async () => {
  const runtime = await json("web/public/media/runtime-manifest.json");
  const cue = runtime.assets.find((asset) => asset.cue_id === "scribe-arrives");
  assert.ok(cue, "scribe-arrives runtime media must be registered");
  assert.equal(cue.event_type, "admission.prepared");
  assert.equal(cue.hero_film, undefined);
  assert.equal(cue.reduced_stills.length, 3);
  assert.equal(new Set([cue.poster, ...cue.reduced_stills]).size, 4);
});

test("Room VI PREPARED receipt binds 48 source frames and receipt evidence", async () => {
  const receipt = await json("media-production/receipts/scribe-arrives.json");
  assert.equal(receipt.capture.method, "authored_cut_paper");
  assert.equal(receipt.source_frames.length, 48);
  assert.deepEqual(receipt.exports.map((asset) => asset.kind), [
    "motion", "poster", "reduced_still", "reduced_still", "reduced_still",
  ]);
  assert.deepEqual(receipt.evidence_mapping.evidence_refs, ["event:admission.prepared", "field:receipt_id"]);
});
