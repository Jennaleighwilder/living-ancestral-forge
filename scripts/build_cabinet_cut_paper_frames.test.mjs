import assert from "node:assert/strict";
import test from "node:test";

async function rendererModule() {
  const loaded = await import("./build_cabinet_cut_paper_frames.mjs").catch(() => null);
  assert.ok(loaded, "Room I cut-paper renderer must exist");
  return loaded;
}

function count(svg, pattern) {
  return [...svg.matchAll(pattern)].length;
}

test("all 48 authored frames preserve the countable creature and contain no external image pixels", async () => {
  const { CABINET_FRAME_POSES, renderCabinetFrameSvg } = await rendererModule();
  assert.equal(CABINET_FRAME_POSES.length, 48);
  assert.deepEqual(CABINET_FRAME_POSES.map((pose) => pose.frame), Array.from({ length: 48 }, (_, frame) => frame));

  for (const pose of CABINET_FRAME_POSES) {
    const svg = renderCabinetFrameSvg(pose.frame);
    assert.equal(count(svg, /data-eye=/g), 3, `frame ${pose.frame} eye count`);
    assert.equal(count(svg, /data-ear=/g), 2, `frame ${pose.frame} ear count`);
    assert.equal(count(svg, /data-wing=/g), 4, `frame ${pose.frame} wing count`);
    assert.equal(count(svg, /data-tail-pearl=/g), 1, `frame ${pose.frame} tail terminal count`);
    assert.doesNotMatch(svg, /<image\b|\bhref=/i, `frame ${pose.frame} imports external pixels`);
    assert.match(svg, new RegExp(`data-authored-frame="${pose.frame}"`));
  }
});

test("the registered safe cuts show blank sleep, locked 33, and the fully awake identity", async () => {
  const { renderCabinetFrameSvg } = await rendererModule();
  const beginning = renderCabinetFrameSvg(0);
  const irreversible = renderCabinetFrameSvg(23);
  const end = renderCabinetFrameSvg(47);

  assert.equal(count(beginning, /data-seed-segment=/g), 0);
  assert.equal(count(beginning, /data-eye="lit"/g), 0);
  assert.equal(count(irreversible, /data-seed-segment=/g), 10);
  assert.match(irreversible, /aria-label="seed 33 fully etched"/);
  assert.equal(count(end, /data-seed-segment=/g), 10);
  assert.equal(count(end, /data-eye="lit"/g), 3);
  assert.match(end, /data-world-state="CABINET_AWAKE"/);
});
