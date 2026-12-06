import { createHash, randomBytes } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  computeIdentityRungChainHead,
  helixObjectKey,
  type HelixLocationReceipt,
  type HelixObjectIdentity,
  type HelixRecoveryReceipt,
  type HelixTransitionReceipt,
} from "./contracts";
import { NeonHelixIdentityStore } from "./neon-identity-store";

const connectionString = process.env.HELIX_TEST_DATABASE_URL;
const disposableConfirmed = process.env.HELIX_TEST_DATABASE_DISPOSABLE === "1";
const integrationEnabled = Boolean(connectionString && disposableConfirmed);

function digest(seed: string): string {
  return `sha256:${createHash("sha256").update(seed).digest("hex")}`;
}

describe.skipIf(!integrationEnabled)("NeonHelixIdentityStore disposable integration", () => {
  it("migrates, transitions to degraded custody, and appends a durable recovery", async () => {
    const store = NeonHelixIdentityStore.fromConnectionString(connectionString!);
    await store.migrate();

    const nonce = randomBytes(24).toString("hex");
    const objectSha256 = digest(`object:${nonce}`);
    const runId = digest(`run:${nonce}`);
    const transitionId = digest(`transition:${nonce}`);
    const recoveryId = digest(`recovery:${nonce}`);
    const registeredAt = new Date().toISOString();
    const degradedAt = new Date(Date.now() + 1_000).toISOString();
    const recoveredAt = new Date(Date.now() + 2_000).toISOString();

    const registered = await store.register({
      metadata: {
        object_sha256: objectSha256,
        byte_count: 3,
        media_type: "application/vnd.wrentech.wren-gift",
        semantic_role: "wren-gift",
        run_id: runId,
        generation: 0,
        parent_object_sha256: null,
      },
      registeredAt,
    });
    expect(registered.status).toBe("CREATED");

    const cold: HelixLocationReceipt = {
      schema: "helix.location/v1",
      custodian: "cold",
      provider: "s3-compatible",
      object_key: helixObjectKey(objectSha256),
      payload_sha256: objectSha256,
      byte_count: 3,
      etag: '"cold-integration"',
      version_id: `version-${nonce}`,
      verified_at: degradedAt,
    };
    const degradedHead = computeIdentityRungChainHead({
      schema: "helix.rung/v1",
      object_sha256: registered.record!.identity.object_sha256,
      byte_count: registered.record!.identity.byte_count,
      media_type: registered.record!.identity.media_type,
      semantic_role: registered.record!.identity.semantic_role,
      run_id: registered.record!.identity.run_id,
      generation: registered.record!.identity.generation,
      parent_object_sha256: registered.record!.identity.parent_object_sha256,
      prior_chain_head: registered.record!.identity.chain_head,
      hot: null,
      cold,
      state: "DEGRADED",
      issued_at: degradedAt,
    });
    const degradedIdentity: HelixObjectIdentity = {
      ...registered.record!.identity,
      state: "DEGRADED",
      chain_head: degradedHead,
      updated_at: degradedAt,
    };
    const degradedTransition: HelixTransitionReceipt = {
      schema: "helix.transition/v1",
      receipt_id: transitionId,
      object_sha256: objectSha256,
      prior_chain_head: registered.record!.identity.chain_head,
      chain_head: degradedHead,
      from_state: "REGISTERED",
      to_state: "DEGRADED",
      hot: null,
      cold,
      issued_at: degradedAt,
    };
    expect(await store.compareAndSwap({
      objectSha256,
      expectedChainHead: registered.record!.identity.chain_head,
      nextIdentity: degradedIdentity,
      transition: degradedTransition,
    })).toBe("COMMITTED");

    const restoredHot: HelixLocationReceipt = {
      schema: "helix.location/v1",
      custodian: "hot",
      provider: "vercel-blob",
      object_key: helixObjectKey(objectSha256),
      payload_sha256: objectSha256,
      byte_count: 3,
      etag: '"restored-integration"',
      version_id: null,
      verified_at: recoveredAt,
    };
    const recoveredHead = computeIdentityRungChainHead({
      schema: "helix.rung/v1",
      object_sha256: degradedIdentity.object_sha256,
      byte_count: degradedIdentity.byte_count,
      media_type: degradedIdentity.media_type,
      semantic_role: degradedIdentity.semantic_role,
      run_id: degradedIdentity.run_id,
      generation: degradedIdentity.generation,
      parent_object_sha256: degradedIdentity.parent_object_sha256,
      prior_chain_head: degradedIdentity.chain_head,
      hot: restoredHot,
      cold,
      state: "MATERIALIZED_VERIFIED",
      issued_at: recoveredAt,
    });
    const recoveredIdentity: HelixObjectIdentity = {
      ...degradedIdentity,
      state: "MATERIALIZED_VERIFIED",
      chain_head: recoveredHead,
      updated_at: recoveredAt,
    };
    const recovery: HelixRecoveryReceipt = {
      schema: "helix.recovery/v1",
      receipt_id: recoveryId,
      object_sha256: objectSha256,
      prior_chain_head: degradedIdentity.chain_head,
      chain_head: recoveredHead,
      source: "cold",
      restored: "hot",
      source_location: cold,
      restored_location: restoredHot,
      recovered_at: recoveredAt,
    };
    expect(await store.appendRecovery({
      objectSha256,
      expectedChainHead: degradedIdentity.chain_head,
      nextIdentity: recoveredIdentity,
      recovery,
    })).toBe("COMMITTED");

    const record = await store.read(objectSha256);
    expect(record?.identity.state).toBe("MATERIALIZED_VERIFIED");
    expect(record?.transitions).toEqual([degradedTransition]);
    expect(record?.recoveries).toEqual([recovery]);
    expect(record?.hot).toEqual(restoredHot);
    expect(record?.cold).toEqual(cold);
  });
});
