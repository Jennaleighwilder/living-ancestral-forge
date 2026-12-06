import assert from "node:assert/strict";
import test from "node:test";

import { parseReconcileArgs } from "./helix_reconcile.mjs";

const DIGEST = `sha256:${"a".repeat(64)}`;
const HEAD = `sha256:${"b".repeat(64)}`;

test("reconcile is bounded and dry-run by default", () => {
  assert.deepEqual(parseReconcileArgs([]), {
    pageSize: 25,
    maxObjects: 100,
    repair: null,
  });
  assert.deepEqual(parseReconcileArgs(["--page-size", "10", "--max-objects", "50"]), {
    pageSize: 10,
    maxObjects: 50,
    repair: null,
  });
});

test("repair requires one exact digest and authority chain head", () => {
  assert.throws(() => parseReconcileArgs(["--repair"]), /--object.*--chain-head/u);
  assert.throws(() => parseReconcileArgs([
    "--repair", "--object", "helix/", "--chain-head", HEAD,
  ]), /digest/u);
  assert.deepEqual(parseReconcileArgs([
    "--repair",
    "--object", DIGEST,
    "--chain-head", HEAD,
  ]), {
    pageSize: 25,
    maxObjects: 100,
    repair: { objectSha256: DIGEST, expectedChainHead: HEAD },
  });
});

test("reconcile rejects unbounded pages and unknown flags", () => {
  assert.throws(() => parseReconcileArgs(["--page-size", "101"]), /page-size/u);
  assert.throws(() => parseReconcileArgs(["--max-objects", "10001"]), /max-objects/u);
  assert.throws(() => parseReconcileArgs(["--delete"]), /unknown/u);
});
