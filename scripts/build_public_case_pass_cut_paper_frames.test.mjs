import assert from "node:assert/strict";
import test from "node:test";

async function publicPassRenderer() {
  const loaded = await import("./build_public_case_pass_cut_paper_frames.mjs").catch(() => null);
  assert.ok(loaded, "Room III public-case-pass authored renderer must exist");
  return loaded;
}

test("public case pass owns 36 explicit replacement poses without interpolation", async () => {
  const { PUBLIC_CASE_PASS_FRAME_POSES } = await publicPassRenderer();
  assert.equal(PUBLIC_CASE_PASS_FRAME_POSES.length, 36);
  assert.deepEqual(
    PUBLIC_CASE_PASS_FRAME_POSES.map((pose) => pose.frame),
    Array.from({ length: 36 }, (_, frame) => frame),
  );
  assert.ok(PUBLIC_CASE_PASS_FRAME_POSES.every((pose) => pose.interpolated === false));
});

test("public case pass binds the active, mark-lit, and recorded safe cuts", async () => {
  const { renderPublicCasePassFrameSvg } = await publicPassRenderer();
  assert.match(renderPublicCasePassFrameSvg(0), /data-world-state="PUBLIC_CASE_ACTIVE"/);
  assert.match(renderPublicCasePassFrameSvg(17), /data-world-state="PUBLIC_MARK_LIT"/);
  assert.match(renderPublicCasePassFrameSvg(35), /data-world-state="PUBLIC_CASE_RECORDED"/);
});

test("public case pass exposes only the public comparison and never invents GOLD or hidden proof", async () => {
  const { renderPublicCasePassFrameSvg } = await publicPassRenderer();
  for (const frame of [0, 17, 35]) {
    const svg = renderPublicCasePassFrameSvg(frame);
    assert.match(svg, /data-authoritative-event="public\.case_passed"/);
    assert.match(svg, /data-public-comparison="expected-actual"/);
    assert.match(svg, /data-status-authority="withheld"/);
    assert.doesNotMatch(svg, /data-status="(?:GOLD|SCAR)"/);
    assert.doesNotMatch(svg, /data-hidden-proof=/);
    assert.doesNotMatch(svg, /data-lineage-proof=/);
  }
});

test("public case pass lights exactly one durable public mark and keeps object counts fixed", async () => {
  const { renderPublicCasePassFrameSvg } = await publicPassRenderer();
  const beginning = renderPublicCasePassFrameSvg(0);
  const irreversible = renderPublicCasePassFrameSvg(17);
  const end = renderPublicCasePassFrameSvg(35);

  assert.match(beginning, /data-public-mark="unlit"/);
  assert.match(irreversible, /data-public-mark="lit"/);
  assert.match(end, /data-public-mark="recorded"/);
  for (const svg of [beginning, irreversible, end]) {
    assert.equal((svg.match(/data-candidate="one"/g) ?? []).length, 1);
    assert.equal((svg.match(/data-witness="(?:left|right)"/g) ?? []).length, 2);
    assert.equal((svg.match(/data-public-mark=/g) ?? []).length, 1);
  }
});
