import assert from "node:assert/strict";
import test from "node:test";

import { parseColdRecoveryArgs } from "./helix_cold_recovery.mjs";

const DIGEST = `sha256:${"c".repeat(64)}`;
const HEAD = `sha256:${"d".repeat(64)}`;

test("cold recovery requires exact identity arguments and previews by default", () => {
  assert.throws(() => parseColdRecoveryArgs([]), /--object.*--chain-head/u);
  assert.deepEqual(parseColdRecoveryArgs([
    "--object", DIGEST,
    "--chain-head", HEAD,
  ]), {
    objectSha256: DIGEST,
    expectedChainHead: HEAD,
    dryRun: true,
  });
});

test("cold recovery mutates only with an explicit execute flag", () => {
  assert.deepEqual(parseColdRecoveryArgs([
    "--object", DIGEST,
    "--chain-head", HEAD,
    "--execute",
  ]), {
    objectSha256: DIGEST,
    expectedChainHead: HEAD,
    dryRun: false,
  });
  assert.throws(() => parseColdRecoveryArgs([
    "--object", "helix/v1/sha256/cc",
    "--chain-head", HEAD,
  ]), /digest/u);
  assert.throws(() => parseColdRecoveryArgs(["--prefix", "helix/v1/"]), /unknown/u);
});
