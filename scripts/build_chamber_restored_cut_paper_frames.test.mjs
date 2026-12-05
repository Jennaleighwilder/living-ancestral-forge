import assert from "node:assert/strict";
import test from "node:test";

async function restorationRenderer() {
  const loaded = await import("./build_chamber_restored_cut_paper_frames.mjs").catch(() => null);
  assert.ok(loaded, "Room V chamber-restored authored renderer must exist");
  return loaded;
}

test("restoration chamber owns 60 explicit replacement poses without interpolation", async () => {
  const { CHAMBER_RESTORED_FRAME_POSES } = await restorationRenderer();
  assert.equal(CHAMBER_RESTORED_FRAME_POSES.length, 60);
  assert.deepEqual(CHAMBER_RESTORED_FRAME_POSES.map((pose) => pose.frame), Array.from({ length: 60 }, (_, frame) => frame));
  assert.ok(CHAMBER_RESTORED_FRAME_POSES.every((pose) => pose.interpolated === false));
});
test("restoration chamber binds displaced, restoration-locked, and restored safe cuts", async () => {
  const { renderChamberRestoredFrameSvg } = await restorationRenderer();
  assert.match(renderChamberRestoredFrameSvg(0), /data-world-state="ROOM_DISPLACED"/);
  assert.match(renderChamberRestoredFrameSvg(35), /data-world-state="RESTORATION_LOCKED"/);
  assert.match(renderChamberRestoredFrameSvg(59), /data-world-state="ROOM_RESTORED"/);
});

test("restoration is forward reassembly and never erases the terminal result", async () => {
  const { renderChamberRestoredFrameSvg } = await restorationRenderer();
  for (const frame of [0, 35, 59]) {
    const svg = renderChamberRestoredFrameSvg(frame);
    assert.match(svg, /data-restoration-model="forward-reassembly"/);
    assert.match(svg, /data-terminal-result="preserved"/);
    assert.doesNotMatch(svg, /data-time-direction="reverse"/);
  }
});
