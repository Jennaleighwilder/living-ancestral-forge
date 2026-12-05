import assert from "node:assert/strict";
import test from "node:test";

async function abortedRenderer() {
  const loaded = await import("./build_admission_aborted_cut_paper_frames.mjs").catch(() => null);
  assert.ok(loaded, "Room VI admission-aborted authored renderer must exist");
  return loaded;
}

test("aborted admission owns 48 explicit replacement poses without interpolation", async () => {
  const { ADMISSION_ABORTED_FRAME_POSES } = await abortedRenderer();
  assert.equal(ADMISSION_ABORTED_FRAME_POSES.length, 48);
  assert.deepEqual(ADMISSION_ABORTED_FRAME_POSES.map((pose) => pose.frame), Array.from({ length: 48 }, (_, frame) => frame));
  assert.ok(ADMISSION_ABORTED_FRAME_POSES.every((pose) => pose.interpolated === false));
});

test("aborted admission binds unsealed, blackened, and aborted safe cuts", async () => {
  const { renderAdmissionAbortedFrameSvg } = await abortedRenderer();
  assert.match(renderAdmissionAbortedFrameSvg(0), /data-world-state="PAGE_UNSEALED"/);
  assert.match(renderAdmissionAbortedFrameSvg(24), /data-world-state="PAGE_BLACKENED"/);
  assert.match(renderAdmissionAbortedFrameSvg(47), /data-world-state="ADMISSION_ABORTED"/);
});

test("aborted admission preserves the failure without inventing commit or lineage", async () => {
  const { renderAdmissionAbortedFrameSvg } = await abortedRenderer();
  for (const frame of [0, 24, 47]) {
    const svg = renderAdmissionAbortedFrameSvg(frame);
    assert.match(svg, /data-abort-authority="event-bound"/);
    assert.doesNotMatch(svg, /data-admission-status="COMMITTED"/);
    assert.doesNotMatch(svg, /data-status="GOLD"/);
    assert.doesNotMatch(svg, /data-lineage-edge="created"/);
  }
});
