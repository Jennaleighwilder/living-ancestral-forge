import assert from "node:assert/strict";
import test from "node:test";

async function lineageRenderer() {
  const loaded = await import("./build_lineage_rooted_cut_paper_frames.mjs").catch(() => null);
  assert.ok(loaded, "Room VI root-joins authored renderer must exist");
  return loaded;
}

test("root joins owns 60 explicit replacement poses without interpolation", async () => {
  const { LINEAGE_ROOTED_FRAME_POSES } = await lineageRenderer();
  assert.equal(LINEAGE_ROOTED_FRAME_POSES.length, 60);
  assert.deepEqual(LINEAGE_ROOTED_FRAME_POSES.map((pose) => pose.frame), Array.from({ length: 60 }, (_, frame) => frame));
  assert.ok(LINEAGE_ROOTED_FRAME_POSES.every((pose) => pose.interpolated === false));
});

test("root joins binds unsealed, committed, and lineage-rooted safe cuts", async () => {
  const { renderLineageRootedFrameSvg } = await lineageRenderer();
  assert.match(renderLineageRootedFrameSvg(0), /data-world-state="PAGE_UNSEALED"/);
  assert.match(renderLineageRootedFrameSvg(29), /data-world-state="RECEIPT_COMMITTED"/);
  assert.match(renderLineageRootedFrameSvg(59), /data-world-state="LINEAGE_ROOTED"/);
});

test("gold roots appear only after the committed lineage event", async () => {
  const { renderLineageRootedFrameSvg } = await lineageRenderer();
  const unsealed = renderLineageRootedFrameSvg(0);
  const committed = renderLineageRootedFrameSvg(29);
  const rooted = renderLineageRootedFrameSvg(59);
  assert.match(unsealed, /data-commit-status="UNSEALED"/);
  assert.match(unsealed, /data-root-progress="0"/);
  assert.match(unsealed, /stroke-dashoffset="1000"[^>]*opacity="0"|opacity="0"[^>]*stroke-dashoffset="1000"/);
  assert.doesNotMatch(unsealed, />GOLD CHILD</);
  assert.match(committed, /data-commit-status="COMMITTED"/);
  assert.match(committed, /data-root-progress="1"/);
  assert.match(committed, /stroke-dashoffset="968"/);
  assert.match(committed, />GOLD CHILD</);
  assert.match(rooted, /data-lineage-edge="created"/);
  assert.match(rooted, /stroke-dashoffset="0"/);
  assert.match(rooted, /data-parent-count="2"/);
  assert.match(rooted, /data-child-count="1"/);
  for (const svg of [unsealed, committed, rooted]) {
    assert.doesNotMatch(svg, /data-status="SCAR"/);
    assert.doesNotMatch(svg, /data-lineage-authority="inferred"/);
  }
});
