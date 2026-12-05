import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);
const json = async (path) => JSON.parse(await readFile(new URL(path, root), "utf8"));

test("generated browser fixtures carry a real sealed ABORTED event", async () => {
  const fixtureSource = await readFile(new URL("web/src/lib/schemas/fixtures.ts", root), "utf8");
  assert.match(fixtureSource, /export const pythonProducedAbortedEvent = \{/);
  assert.match(fixtureSource, /"event_type": "admission\.aborted"/);
  assert.match(fixtureSource, /"error_code": "IntegrityError"/);
});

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

test("Room VI registers the ABORTED page cue without inventing an AI hero film", async () => {
  const runtime = await json("web/public/media/runtime-manifest.json");
  const cue = runtime.assets.find((asset) => asset.cue_id === "admission-aborted-page");
  assert.ok(cue, "admission-aborted-page runtime media must be registered");
  assert.equal(cue.event_type, "admission.aborted");
  assert.equal(cue.hero_film, undefined);
  assert.equal(cue.reduced_stills.length, 3);
  assert.equal(new Set([cue.poster, ...cue.reduced_stills]).size, 4);
});

test("Room VI ABORTED receipt binds 48 source frames and failure evidence", async () => {
  const receipt = await json("media-production/receipts/admission-aborted-page.json");
  assert.equal(receipt.capture.method, "authored_cut_paper");
  assert.equal(receipt.source_frames.length, 48);
  assert.deepEqual(receipt.exports.map((asset) => asset.kind), [
    "motion", "poster", "reduced_still", "reduced_still", "reduced_still",
  ]);
  assert.deepEqual(receipt.evidence_mapping.evidence_refs, ["event:admission.aborted", "field:reason"]);
});

test("Room VI registers the committed lineage cue without inventing an AI hero film", async () => {
  const runtime = await json("web/public/media/runtime-manifest.json");
  const cue = runtime.assets.find((asset) => asset.cue_id === "root-joins");
  assert.ok(cue, "root-joins runtime media must be registered");
  assert.equal(cue.event_type, "lineage.edge_created");
  assert.equal(cue.hero_film, undefined);
  assert.equal(cue.reduced_stills.length, 3);
  assert.equal(new Set([cue.poster, ...cue.reduced_stills]).size, 4);
});

test("Room VI lineage receipt binds 60 source frames and exact ancestry evidence", async () => {
  const receipt = await json("media-production/receipts/root-joins.json");
  assert.equal(receipt.capture.method, "authored_cut_paper");
  assert.equal(receipt.source_frames.length, 60);
  assert.deepEqual(receipt.exports.map((asset) => asset.kind), [
    "motion", "poster", "reduced_still", "reduced_still", "reduced_still",
  ]);
  assert.deepEqual(receipt.evidence_mapping.evidence_refs, [
    "event:lineage.edge_created", "field:parent_ids", "field:child_id",
  ]);
});

test("Room VI registers inherited memory without inventing an AI hero film", async () => {
  const runtime = await json("web/public/media/runtime-manifest.json");
  const cue = runtime.assets.find((asset) => asset.cue_id === "inherited-memory");
  assert.ok(cue, "inherited-memory runtime media must be registered");
  assert.equal(cue.event_type, "prior.verified_updated");
  assert.equal(cue.hero_film, undefined);
  assert.equal(cue.reduced_stills.length, 3);
  assert.equal(new Set([cue.poster, ...cue.reduced_stills]).size, 4);
});

test("Room VI inherited-memory receipt binds 48 frames to prior evidence", async () => {
  const receipt = await json("media-production/receipts/inherited-memory.json");
  assert.equal(receipt.capture.method, "authored_cut_paper");
  assert.equal(receipt.source_frames.length, 48);
  assert.deepEqual(receipt.exports.map((asset) => asset.kind), [
    "motion", "poster", "reduced_still", "reduced_still", "reduced_still",
  ]);
  assert.deepEqual(receipt.evidence_mapping.evidence_refs, ["event:prior.verified_updated", "field:priors"]);
});
