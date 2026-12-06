import assert from "node:assert/strict";
import test from "node:test";

async function keyBurnRenderer() {
  const loaded = await import("./build_key_burns_cut_paper_frames.mjs").catch(() => null);
  assert.ok(loaded, "Room IV key-burns authored renderer must exist");
  return loaded;
}

test("hidden key burn owns 48 explicit replacement poses without interpolation", async () => {
  const { KEY_BURNS_FRAME_POSES } = await keyBurnRenderer();
  assert.equal(KEY_BURNS_FRAME_POSES.length, 48);
  assert.deepEqual(
    KEY_BURNS_FRAME_POSES.map((pose) => pose.frame),
    Array.from({ length: 48 }, (_, frame) => frame),
  );
  assert.ok(KEY_BURNS_FRAME_POSES.every((pose) => pose.interpolated === false));
});

test("hidden key burn binds ready, consumed, and spent safe cuts", async () => {
  const { renderKeyBurnsFrameSvg } = await keyBurnRenderer();
  assert.match(renderKeyBurnsFrameSvg(0), /data-world-state="HIDDEN_GATE_READY"/);
  assert.match(renderKeyBurnsFrameSvg(28), /data-world-state="HIDDEN_KEY_CONSUMED"/);
  assert.match(renderKeyBurnsFrameSvg(47), /data-world-state="HIDDEN_GATE_SPENT"/);
});

test("the one-use key is present once, consumed once, and never returns", async () => {
  const { renderKeyBurnsFrameSvg } = await keyBurnRenderer();
  assert.match(renderKeyBurnsFrameSvg(0), /data-key-state="present"/);
  assert.match(renderKeyBurnsFrameSvg(28), /data-key-state="consumed"/);
  assert.match(renderKeyBurnsFrameSvg(47), /data-key-state="spent"/);
  for (const frame of [28, 35, 47]) {
    assert.doesNotMatch(renderKeyBurnsFrameSvg(frame), /data-visible-key="true"/);
  }
});

test("hidden key burn keeps one warden, one slot, one opaque gate, and reveals no fixture", async () => {
  const { renderKeyBurnsFrameSvg } = await keyBurnRenderer();
  for (const frame of [0, 28, 47]) {
    const svg = renderKeyBurnsFrameSvg(frame);
    assert.equal((svg.match(/data-warden="one"/g) ?? []).length, 1);
    assert.equal((svg.match(/data-key-slot="one"/g) ?? []).length, 1);
    assert.equal((svg.match(/data-hidden-gate="opaque"/g) ?? []).length, 1);
    assert.match(svg, /data-hidden-content="withheld"/);
    assert.doesNotMatch(svg, /data-hidden-result=/);
    assert.doesNotMatch(svg, /data-status="(?:GOLD|SCAR)"/);
  }
});
