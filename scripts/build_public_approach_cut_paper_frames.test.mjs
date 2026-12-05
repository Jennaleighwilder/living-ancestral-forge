import assert from "node:assert/strict";
import test from "node:test";

async function publicRenderer() {
  const loaded = await import("./build_public_approach_cut_paper_frames.mjs").catch(() => null);
  assert.ok(loaded, "Room III public-approach authored renderer must exist");
  return loaded;
}

test("public approach owns 48 explicit replacement poses without interpolation", async () => {
  const { PUBLIC_APPROACH_FRAME_POSES } = await publicRenderer();
  assert.equal(PUBLIC_APPROACH_FRAME_POSES.length, 48);
  assert.deepEqual(PUBLIC_APPROACH_FRAME_POSES.map((pose) => pose.frame), Array.from({ length: 48 }, (_, frame) => frame));
  assert.ok(PUBLIC_APPROACH_FRAME_POSES.every((pose) => pose.interpolated === false));
});

test("public approach binds exact ranking, chamber-entry, and active-case safe cuts", async () => {
  const { renderPublicApproachFrameSvg } = await publicRenderer();
  assert.match(renderPublicApproachFrameSvg(0), /data-world-state="RANKING_VISIBLE"/);
  assert.match(renderPublicApproachFrameSvg(20), /data-world-state="PUBLIC_CHAMBER_ENTERED"/);
  assert.match(renderPublicApproachFrameSvg(47), /data-world-state="PUBLIC_CASE_ACTIVE"/);
});

test("public approach never displays pass, fail, GOLD, or SCAR before a public result exists", async () => {
  const { renderPublicApproachFrameSvg } = await publicRenderer();
  for (const frame of [0, 20, 47]) {
    const svg = renderPublicApproachFrameSvg(frame);
    assert.doesNotMatch(svg, /data-public-result="(?:pass|fail)"/i);
    assert.doesNotMatch(svg, /data-status="(?:GOLD|SCAR)"/);
    assert.match(svg, /data-result-authority="withheld"/);
  }
});
