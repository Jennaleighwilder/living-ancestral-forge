import assert from "node:assert/strict";
import test from "node:test";

async function inheritedRenderer() {
  const loaded = await import("./build_inherited_memory_cut_paper_frames.mjs").catch(() => null);
  assert.ok(loaded, "Room VI inherited-memory authored renderer must exist");
  return loaded;
}

test("inherited memory owns 48 explicit replacement poses without interpolation", async () => {
  const { INHERITED_MEMORY_FRAME_POSES } = await inheritedRenderer();
  assert.equal(INHERITED_MEMORY_FRAME_POSES.length, 48);
  assert.deepEqual(INHERITED_MEMORY_FRAME_POSES.map((pose) => pose.frame), Array.from({ length: 48 }, (_, frame) => frame));
  assert.ok(INHERITED_MEMORY_FRAME_POSES.every((pose) => pose.interpolated === false));
});

test("inherited memory binds rooted, inherited, and nursery-visible safe cuts", async () => {
  const { renderInheritedMemoryFrameSvg } = await inheritedRenderer();
  assert.match(renderInheritedMemoryFrameSvg(0), /data-world-state="LINEAGE_ROOTED"/);
  assert.match(renderInheritedMemoryFrameSvg(23), /data-world-state="PRIOR_INHERITED"/);
  assert.match(renderInheritedMemoryFrameSvg(47), /data-world-state="NURSERY_PRIOR_VISIBLE"/);
});

test("the nursery exposes only the verified family prior transition", async () => {
  const { renderInheritedMemoryFrameSvg } = await inheritedRenderer();
  const rooted = renderInheritedMemoryFrameSvg(0);
  const inherited = renderInheritedMemoryFrameSvg(23);
  const visible = renderInheritedMemoryFrameSvg(47);
  assert.match(rooted, /data-prior-before="1"/);
  assert.match(rooted, /data-visible-prior="1"/);
  assert.match(inherited, /data-prior-after="2"/);
  assert.match(inherited, /data-visible-prior="2"/);
  assert.match(visible, /data-family="ordered_threshold_state_retention"/);
  assert.match(visible, /data-nursery-prior="visible"/);
  for (const svg of [rooted, inherited, visible]) {
    assert.match(svg, /data-prior-authority="event-bound"/);
    assert.doesNotMatch(svg, /data-prior-authority="inferred"/);
    assert.doesNotMatch(svg, /data-status="GOLD"|data-status="SCAR"/);
  }
});
