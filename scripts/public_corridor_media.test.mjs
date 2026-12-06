import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);
const json = async (path) => JSON.parse(await readFile(new URL(path, root), "utf8"));

test("Room III registers public approach without inventing an AI hero film", async () => {
  const runtime = await json("web/public/media/runtime-manifest.json");
  const cue = runtime.assets.find((asset) => asset.cue_id === "public-approach");
  assert.ok(cue, "public-approach runtime media must be registered");
  assert.equal(cue.event_type, "public.case_started");
  assert.equal(cue.hero_film, undefined);
  assert.equal(cue.reduced_stills.length, 3);
  assert.equal(new Set([cue.poster, ...cue.reduced_stills]).size, 4);
});

test("Room III public approach receipt binds all source frames and runtime exports", async () => {
  const receipt = await json("media-production/receipts/public-approach.json");
  assert.equal(receipt.capture.method, "authored_cut_paper");
  assert.equal(receipt.source_frames.length, 48);
  assert.deepEqual(receipt.exports.map((asset) => asset.kind), [
    "motion", "poster", "reduced_still", "reduced_still", "reduced_still",
  ]);
  assert.deepEqual(receipt.evidence_mapping.evidence_refs, ["event:public.case_started", "field:case_id"]);
});

test("Room III registers the public pass as authored evidence with no presentation film authority", async () => {
  const runtime = await json("web/public/media/runtime-manifest.json");
  const cue = runtime.assets.find((asset) => asset.cue_id === "public-case-pass");
  assert.ok(cue, "public-case-pass runtime media must be registered");
  assert.equal(cue.event_type, "public.case_passed");
  assert.equal(cue.hero_film, undefined);
  assert.equal(cue.reduced_stills.length, 3);
  assert.equal(new Set([cue.poster, ...cue.reduced_stills]).size, 4);
});

test("Room III public pass receipt binds 36 authored frames and only public evidence", async () => {
  const receipt = await json("media-production/receipts/public-case-pass.json");
  assert.equal(receipt.capture.method, "authored_cut_paper");
  assert.equal(receipt.source_frames.length, 36);
  assert.deepEqual(receipt.source_frames.map((frame) => frame.frame), Array.from({ length: 36 }, (_, frame) => frame));
  assert.deepEqual(receipt.exports.map((asset) => asset.kind), [
    "motion", "poster", "reduced_still", "reduced_still", "reduced_still",
  ]);
  assert.deepEqual(receipt.evidence_mapping.evidence_refs, [
    "event:public.case_passed", "field:expected", "field:actual",
  ]);
});

test("Room III registers SCAR as authored archival evidence with no presentation film authority", async () => {
  const runtime = await json("web/public/media/runtime-manifest.json");
  const cue = runtime.assets.find((asset) => asset.cue_id === "scar-applied");
  assert.ok(cue, "scar-applied runtime media must be registered");
  assert.equal(cue.event_type, "public.case_failed");
  assert.equal(cue.hero_film, undefined);
  assert.equal(cue.reduced_stills.length, 3);
  assert.equal(new Set([cue.poster, ...cue.reduced_stills]).size, 4);
});

test("Room III SCAR receipt binds 36 authored frames to public failure evidence", async () => {
  const receipt = await json("media-production/receipts/scar-applied.json");
  assert.equal(receipt.capture.method, "authored_cut_paper");
  assert.equal(receipt.source_frames.length, 36);
  assert.deepEqual(receipt.source_frames.map((frame) => frame.frame), Array.from({ length: 36 }, (_, frame) => frame));
  assert.deepEqual(receipt.exports.map((asset) => asset.kind), [
    "motion", "poster", "reduced_still", "reduced_still", "reduced_still",
  ]);
  assert.deepEqual(receipt.evidence_mapping.evidence_refs, [
    "event:public.case_failed", "field:expected", "field:actual",
  ]);
});
