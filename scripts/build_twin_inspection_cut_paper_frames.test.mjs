import assert from "node:assert/strict";
import test from "node:test";

async function twinRenderer() {
  const loaded = await import("./build_twin_inspection_cut_paper_frames.mjs").catch(() => null);
  assert.ok(loaded, "Room II authored cut-paper renderer must exist");
  return loaded;
}

test("Room II owns 48 explicit replacement poses with no interpolated frames", async () => {
  const { TWIN_FRAME_POSES } = await twinRenderer();
  assert.equal(TWIN_FRAME_POSES.length, 48);
  assert.deepEqual(TWIN_FRAME_POSES.map((pose) => pose.frame), Array.from({ length: 48 }, (_, frame) => frame));
  assert.ok(TWIN_FRAME_POSES.every((pose) => pose.interpolated === false));
});

test("Room II binds its three safe cuts to the exact nursery states", async () => {
  const { renderTwinInspectionFrameSvg } = await twinRenderer();
  assert.match(renderTwinInspectionFrameSvg(0), /data-world-state="NURSERY_ACTIVE"/);
  assert.match(renderTwinInspectionFrameSvg(24), /data-world-state="TWINS_MATCHED"/);
  assert.match(renderTwinInspectionFrameSvg(47), /data-world-state="RANKING_VISIBLE"/);
});

test("Room II changes procession order without changing the five candidate identities", async () => {
  const { renderTwinInspectionFrameSvg } = await twinRenderer();
  const beginning = renderTwinInspectionFrameSvg(0);
  const end = renderTwinInspectionFrameSvg(47);
  for (const childId of ["birch", "copper", "moth", "root", "wren"]) {
    assert.match(beginning, new RegExp(`data-child-id="${childId}"`));
    assert.match(end, new RegExp(`data-child-id="${childId}"`));
  }
  assert.match(beginning, /data-procession-order="birch,copper,moth,root,wren"/);
  assert.match(end, /data-procession-order="moth,birch,wren,copper,root"/);
});
