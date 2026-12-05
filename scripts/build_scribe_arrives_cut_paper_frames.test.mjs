import assert from "node:assert/strict";
import test from "node:test";

async function scribeRenderer() {
  const loaded = await import("./build_scribe_arrives_cut_paper_frames.mjs").catch(() => null);
  assert.ok(loaded, "Room VI scribe-arrives authored renderer must exist");
  return loaded;
}

test("scribe arrival owns 48 explicit replacement poses without interpolation", async () => {
  const { SCRIBE_ARRIVES_FRAME_POSES } = await scribeRenderer();
  assert.equal(SCRIBE_ARRIVES_FRAME_POSES.length, 48);
  assert.deepEqual(SCRIBE_ARRIVES_FRAME_POSES.map((pose) => pose.frame), Array.from({ length: 48 }, (_, frame) => frame));
  assert.ok(SCRIBE_ARRIVES_FRAME_POSES.every((pose) => pose.interpolated === false));
});

test("scribe arrival binds queue, prepared receipt, and unsealed page safe cuts", async () => {
  const { renderScribeArrivesFrameSvg } = await scribeRenderer();
  assert.match(renderScribeArrivesFrameSvg(0), /data-world-state="ADMISSION_QUEUE"/);
  assert.match(renderScribeArrivesFrameSvg(27), /data-world-state="RECEIPT_PREPARED"/);
  assert.match(renderScribeArrivesFrameSvg(47), /data-world-state="PAGE_UNSEALED"/);
});

test("prepared admission never claims commit, GOLD, or ancestry", async () => {
  const { renderScribeArrivesFrameSvg } = await scribeRenderer();
  for (const frame of [0, 27, 47]) {
    const svg = renderScribeArrivesFrameSvg(frame);
    assert.match(svg, /data-commit-authority="withheld"/);
    assert.doesNotMatch(svg, /data-admission-status="COMMITTED"/);
    assert.doesNotMatch(svg, /data-status="GOLD"/);
    assert.doesNotMatch(svg, /data-lineage-edge="created"/);
  }
});
