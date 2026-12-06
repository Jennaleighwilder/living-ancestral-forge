import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  HelixDepositMetadataSchema,
  HelixLocationReceiptSchema,
  HelixMaterializationStateSchema,
  HelixObjectIdentitySchema,
  HelixRecoveryReceiptSchema,
  HelixTransitionReceiptSchema,
  computeIdentityRungChainHead,
  helixObjectKey,
} from "./contracts";
import { canonicalIdentityRung } from "./canonical";

const DIGEST_A = `sha256:${"a".repeat(64)}`;
const DIGEST_B = `sha256:${"b".repeat(64)}`;
const DIGEST_C = `sha256:${"c".repeat(64)}`;
const DIGEST_D = `sha256:${"d".repeat(64)}`;
const NOW = "2026-12-06T00:00:00.000Z";

const location = {
  schema: "helix.location/v1" as const,
  custodian: "hot" as const,
  provider: "vercel-blob" as const,
  object_key: `helix/v1/sha256/aa/${"a".repeat(64)}`,
  payload_sha256: DIGEST_A,
  byte_count: 3,
  etag: '"hot-etag"',
  version_id: null,
  verified_at: NOW,
};

const identity = {
  schema: "helix.object/v1" as const,
  object_sha256: DIGEST_A,
  byte_count: 3,
  media_type: "application/vnd.wrentech.wren-gift",
  semantic_role: "wren-gift" as const,
  run_id: DIGEST_B,
  generation: 1,
  parent_object_sha256: DIGEST_C,
  state: "MATERIALIZED_VERIFIED" as const,
  chain_head: DIGEST_D,
  created_at: NOW,
  updated_at: NOW,
};

describe("Helix contracts", () => {
  it("admits exactly the seven materialization states", () => {
    expect(HelixMaterializationStateSchema.options).toEqual([
      "REGISTERED",
      "REMOTE_ONLY",
      "MATERIALIZING",
      "MATERIALIZED_VERIFIED",
      "DEGRADED",
      "QUARANTINED",
      "RETIRED",
    ]);
    expect(() => HelixMaterializationStateSchema.parse("READY")).toThrow();
  });

  it("derives one traversal-proof object key from a validated digest", () => {
    expect(helixObjectKey(DIGEST_A)).toBe(
      `helix/v1/sha256/aa/${"a".repeat(64)}`,
    );
    for (const invalid of [
      "a".repeat(64),
      `sha256:${"A".repeat(64)}`,
      "sha256:../artifact",
      `sha256:${"a".repeat(63)}`,
    ]) {
      expect(() => helixObjectKey(invalid)).toThrow();
    }
    expect(() => HelixLocationReceiptSchema.parse({
      ...location,
      object_key: `helix/v1/sha256/bb/${"a".repeat(64)}`,
    })).toThrow();
  });

  it("rejects malformed or unbounded deposit metadata", () => {
    const valid = {
      object_sha256: DIGEST_A,
      byte_count: 3,
      media_type: "application/vnd.wrentech.wren-gift",
      semantic_role: "wren-gift",
      run_id: DIGEST_B,
      generation: 1,
      parent_object_sha256: DIGEST_C,
    };
    expect(HelixDepositMetadataSchema.parse(valid)).toEqual(valid);
    expect(() => HelixDepositMetadataSchema.parse({ ...valid, object_sha256: `sha256:${"A".repeat(64)}` })).toThrow();
    expect(() => HelixDepositMetadataSchema.parse({ ...valid, media_type: "text/plain; secret=yes" })).toThrow();
    expect(() => HelixDepositMetadataSchema.parse({ ...valid, semantic_role: "whatever" })).toThrow();
    expect(() => HelixDepositMetadataSchema.parse({ ...valid, generation: -1 })).toThrow();
    expect(() => HelixDepositMetadataSchema.parse({ ...valid, byte_count: Number.MAX_SAFE_INTEGER + 1 })).toThrow();
    expect(() => HelixDepositMetadataSchema.parse({ ...valid, extra: "unsigned" })).toThrow();
  });

  it("keeps object identities strict and time ordered", () => {
    expect(HelixObjectIdentitySchema.parse(identity)).toEqual(identity);
    expect(() => HelixObjectIdentitySchema.parse({ ...identity, extra: "not-signed" })).toThrow();
    expect(() => HelixObjectIdentitySchema.parse({ ...identity, updated_at: "2026-12-05T23:59:59.999Z" })).toThrow();
  });

  it("keeps provider evidence bounded and provider-specific", () => {
    expect(HelixLocationReceiptSchema.parse(location)).toEqual(location);
    expect(() => HelixLocationReceiptSchema.parse({ ...location, provider: "s3-compatible", custodian: "hot" })).toThrow();
    expect(() => HelixLocationReceiptSchema.parse({ ...location, url: "https://private.example/secret" })).toThrow();
    expect(() => HelixLocationReceiptSchema.parse({ ...location, etag: "\nleak" })).toThrow();
  });

  it("requires both custodians for a verified transition", () => {
    const cold = {
      ...location,
      custodian: "cold" as const,
      provider: "s3-compatible" as const,
      etag: '"cold-etag"',
      version_id: "cold-version-1",
    };
    const transition = {
      schema: "helix.transition/v1" as const,
      receipt_id: DIGEST_B,
      object_sha256: DIGEST_A,
      prior_chain_head: DIGEST_C,
      chain_head: DIGEST_D,
      from_state: "REGISTERED" as const,
      to_state: "MATERIALIZED_VERIFIED" as const,
      hot: location,
      cold,
      issued_at: NOW,
    };
    expect(HelixTransitionReceiptSchema.parse(transition)).toEqual(transition);
    expect(() => HelixTransitionReceiptSchema.parse({ ...transition, cold: null })).toThrow();
    expect(() => HelixTransitionReceiptSchema.parse({ ...transition, debug: true })).toThrow();
  });

  it("binds recovery receipts to the prior and restored custody evidence", () => {
    const restoredHot = { ...location, etag: '"restored-hot"' };
    const recovery = {
      schema: "helix.recovery/v1" as const,
      receipt_id: DIGEST_B,
      object_sha256: DIGEST_A,
      prior_chain_head: DIGEST_C,
      chain_head: DIGEST_D,
      source: "cold" as const,
      restored: "hot" as const,
      source_location: { ...location, custodian: "cold" as const, provider: "s3-compatible" as const },
      restored_location: restoredHot,
      recovered_at: NOW,
    };
    expect(HelixRecoveryReceiptSchema.parse(recovery)).toEqual(recovery);
    expect(() => HelixRecoveryReceiptSchema.parse({ ...recovery, source: "hot", restored: "hot" })).toThrow();
  });

  it("canonicalizes every identity-rung field before hashing the next chain head", () => {
    const rung = {
      schema: "helix.rung/v1" as const,
      object_sha256: DIGEST_A,
      byte_count: 3,
      media_type: "application/octet-stream",
      semantic_role: "wren-gift" as const,
      run_id: DIGEST_B,
      generation: 1,
      parent_object_sha256: DIGEST_C,
      prior_chain_head: DIGEST_D,
      hot: null,
      cold: null,
      state: "REGISTERED" as const,
      issued_at: NOW,
    };
    const expected = `{"byte_count":3,"cold":null,"generation":1,"hot":null,"issued_at":"${NOW}","media_type":"application/octet-stream","object_sha256":"${DIGEST_A}","parent_object_sha256":"${DIGEST_C}","prior_chain_head":"${DIGEST_D}","run_id":"${DIGEST_B}","schema":"helix.rung/v1","semantic_role":"wren-gift","state":"REGISTERED"}`;
    expect(canonicalIdentityRung(rung)).toBe(expected);
    expect(computeIdentityRungChainHead(rung)).toBe(
      `sha256:${createHash("sha256").update(expected, "utf8").digest("hex")}`,
    );
  });
});
