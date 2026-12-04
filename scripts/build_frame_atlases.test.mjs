import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("Room I atlas build gives the poster and all three reduced states distinct files", async () => {
  const receipt = JSON.parse(await readFile(
    new URL("../media-production/receipts/cabinet-wakes.json", import.meta.url),
    "utf8",
  ));
  const runtime = JSON.parse(await readFile(
    new URL("../web/public/media/runtime-manifest.json", import.meta.url),
    "utf8",
  ));
  const room = runtime.assets.find((asset) => asset.cue_id === "cabinet-wakes");
  assert.equal(receipt.exports.length, 5);
  assert.equal(new Set([room.poster, ...room.reduced_stills]).size, 4);
  assert.ok(!room.reduced_stills.includes(room.poster));
  assert.deepEqual(
    receipt.exports.map((asset) => asset.kind),
    ["motion", "poster", "reduced_still", "reduced_still", "reduced_still"],
  );
});
