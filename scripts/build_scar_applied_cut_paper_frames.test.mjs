import assert from "node:assert/strict";
import test from "node:test";

async function scarRenderer() {
  const loaded = await import("./build_scar_applied_cut_paper_frames.mjs").catch(() => null);
  assert.ok(loaded, "Room III scar-applied authored renderer must exist");
  return loaded;
}

test("SCAR archival owns 36 explicit replacement poses without interpolation", async () => {
  const { SCAR_APPLIED_FRAME_POSES } = await scarRenderer();
  assert.equal(SCAR_APPLIED_FRAME_POSES.length, 36);
  assert.deepEqual(
    SCAR_APPLIED_FRAME_POSES.map((pose) => pose.frame),
    Array.from({ length: 36 }, (_, frame) => frame),
  );
  assert.ok(SCAR_APPLIED_FRAME_POSES.every((pose) => pose.interpolated === false));
});

test("SCAR archival binds active, applied, and archived safe cuts", async () => {
  const { renderScarAppliedFrameSvg } = await scarRenderer();
  assert.match(renderScarAppliedFrameSvg(0), /data-world-state="PUBLIC_CASE_ACTIVE"/);
  assert.match(renderScarAppliedFrameSvg(17), /data-world-state="SCAR_APPLIED"/);
  assert.match(renderScarAppliedFrameSvg(35), /data-world-state="SCAR_ARCHIVED"/);
});

test("SCAR is one durable registry mark on the case plate and never bodily harm", async () => {
  const { renderScarAppliedFrameSvg } = await scarRenderer();
  const beginning = renderScarAppliedFrameSvg(0);
  const applied = renderScarAppliedFrameSvg(17);
  const archived = renderScarAppliedFrameSvg(35);

  assert.match(beginning, /data-scar-state="absent"/);
  assert.match(applied, /data-scar-state="applied"/);
  assert.match(archived, /data-scar-state="archived"/);
  for (const svg of [beginning, applied, archived]) {
    assert.match(svg, /data-scar-surface="case-plate"/);
    assert.match(svg, /data-candidate-harm="none"/);
    assert.equal((svg.match(/data-scar-surface=/g) ?? []).length, 1);
    assert.doesNotMatch(svg, /data-status="GOLD"/);
    assert.doesNotMatch(svg, /data-hidden-proof=/);
    assert.doesNotMatch(svg, /data-lineage-proof=/);
  }
});

test("SCAR archival keeps one candidate, one plate, two witnesses, and one mechanism", async () => {
  const { renderScarAppliedFrameSvg } = await scarRenderer();
  for (const frame of [0, 17, 35]) {
    const svg = renderScarAppliedFrameSvg(frame);
    assert.equal((svg.match(/data-candidate="one"/g) ?? []).length, 1);
    assert.equal((svg.match(/data-case-plate="one"/g) ?? []).length, 1);
    assert.equal((svg.match(/data-witness="(?:left|right)"/g) ?? []).length, 2);
    assert.equal((svg.match(/data-scar-mechanism="one"/g) ?? []).length, 1);
  }
});
