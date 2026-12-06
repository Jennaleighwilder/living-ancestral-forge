import { describe, expect, it } from "vitest";

import {
  computeIdentityRungChainHead,
  helixObjectKey,
  type HelixDepositMetadata,
  type HelixLocationReceipt,
  type HelixMaterializationState,
  type HelixObjectIdentity,
  type HelixRecoveryReceipt,
  type HelixTransitionReceipt,
} from "./contracts";
import type { HelixIdentityStore } from "./identity-store";
import { MemoryHelixIdentityStore } from "./memory-identity-store";

const DIGEST_A = `sha256:${"a".repeat(64)}`;
const DIGEST_B = `sha256:${"b".repeat(64)}`;
const DIGEST_C = `sha256:${"c".repeat(64)}`;
const DIGEST_D = `sha256:${"d".repeat(64)}`;
const DIGEST_E = `sha256:${"e".repeat(64)}`;
const T0 = "2026-12-06T00:00:00.000Z";
const T1 = "2026-12-06T00:00:01.000Z";
const T2 = "2026-12-06T00:00:02.000Z";

const metadata: HelixDepositMetadata = {
  object_sha256: DIGEST_A,
  byte_count: 3,
  media_type: "application/vnd.wrentech.wren-gift",
  semantic_role: "wren-gift",
  run_id: DIGEST_B,
  generation: 1,
  parent_object_sha256: DIGEST_C,
};

function locations(): { hot: HelixLocationReceipt; cold: HelixLocationReceipt } {
  const common = {
    schema: "helix.location/v1" as const,
    object_key: helixObjectKey(DIGEST_A),
    payload_sha256: DIGEST_A,
    byte_count: 3,
    version_id: null,
    verified_at: T1,
  };
  return {
    hot: {
      ...common,
      custodian: "hot",
      provider: "vercel-blob",
      etag: '"hot-etag"',
    },
    cold: {
      ...common,
      custodian: "cold",
      provider: "s3-compatible",
      etag: '"cold-etag"',
      version_id: "cold-v1",
    },
  };
}

function transition(
  current: HelixObjectIdentity,
  toState: HelixMaterializationState,
  receiptId: string,
  issuedAt: string,
  custody: { hot: HelixLocationReceipt | null; cold: HelixLocationReceipt | null } = {
    hot: null,
    cold: null,
  },
): { nextIdentity: HelixObjectIdentity; transition: HelixTransitionReceipt } {
  const chainHead = computeIdentityRungChainHead({
    schema: "helix.rung/v1",
    object_sha256: current.object_sha256,
    byte_count: current.byte_count,
    media_type: current.media_type,
    semantic_role: current.semantic_role,
    run_id: current.run_id,
    generation: current.generation,
    parent_object_sha256: current.parent_object_sha256,
    prior_chain_head: current.chain_head,
    hot: custody.hot,
    cold: custody.cold,
    state: toState,
    issued_at: issuedAt,
  });
  return {
    nextIdentity: {
      ...current,
      state: toState,
      chain_head: chainHead,
      updated_at: issuedAt,
    },
    transition: {
      schema: "helix.transition/v1",
      receipt_id: receiptId,
      object_sha256: current.object_sha256,
      prior_chain_head: current.chain_head,
      chain_head: chainHead,
      from_state: current.state,
      to_state: toState,
      hot: custody.hot,
      cold: custody.cold,
      issued_at: issuedAt,
    },
  };
}

function recovery(
  current: HelixObjectIdentity,
  sourceLocation: HelixLocationReceipt,
  restoredLocation: HelixLocationReceipt,
  receiptId: string,
  recoveredAt: string,
): { nextIdentity: HelixObjectIdentity; recovery: HelixRecoveryReceipt } {
  const chainHead = computeIdentityRungChainHead({
    schema: "helix.rung/v1",
    object_sha256: current.object_sha256,
    byte_count: current.byte_count,
    media_type: current.media_type,
    semantic_role: current.semantic_role,
    run_id: current.run_id,
    generation: current.generation,
    parent_object_sha256: current.parent_object_sha256,
    prior_chain_head: current.chain_head,
    hot: restoredLocation,
    cold: sourceLocation,
    state: "MATERIALIZED_VERIFIED",
    issued_at: recoveredAt,
  });
  return {
    nextIdentity: {
      ...current,
      state: "MATERIALIZED_VERIFIED",
      chain_head: chainHead,
      updated_at: recoveredAt,
    },
    recovery: {
      schema: "helix.recovery/v1",
      receipt_id: receiptId,
      object_sha256: current.object_sha256,
      prior_chain_head: current.chain_head,
      chain_head: chainHead,
      source: "cold",
      restored: "hot",
      source_location: sourceLocation,
      restored_location: restoredLocation,
      recovered_at: recoveredAt,
    },
  };
}

function contract(name: string, createStore: () => HelixIdentityStore): void {
  describe(name, () => {
    it("registers idempotently and rejects conflicting identity metadata", async () => {
      const store = createStore();
      const created = await store.register({ metadata, registeredAt: T0 });
      expect(created.status).toBe("CREATED");
      const retry = await store.register({ metadata, registeredAt: T1 });
      expect(retry.status).toBe("EXISTING");
      expect(retry.record?.identity.created_at).toBe(T0);

      const conflict = await store.register({
        metadata: { ...metadata, media_type: "application/octet-stream" },
        registeredAt: T1,
      });
      expect(conflict.status).toBe("CONFLICT");
      expect((await store.read(DIGEST_A))?.identity.media_type).toBe(metadata.media_type);
    });

    it("commits one valid compare-and-swap transition", async () => {
      const store = createStore();
      const registered = await store.register({ metadata, registeredAt: T0 });
      const command = transition(registered.record!.identity, "MATERIALIZED_VERIFIED", DIGEST_D, T1, locations());
      expect(await store.compareAndSwap({
        objectSha256: DIGEST_A,
        expectedChainHead: registered.record!.identity.chain_head,
        ...command,
      })).toBe("COMMITTED");
      const stored = await store.read(DIGEST_A);
      expect(stored?.identity.state).toBe("MATERIALIZED_VERIFIED");
      expect(stored?.transitions).toEqual([command.transition]);
      expect(stored?.hot).toEqual(command.transition.hot);
      expect(stored?.cold).toEqual(command.transition.cold);
    });

    it("rejects stale and internally inconsistent transition commands", async () => {
      const store = createStore();
      const registered = await store.register({ metadata, registeredAt: T0 });
      const command = transition(registered.record!.identity, "DEGRADED", DIGEST_D, T1);
      expect(await store.compareAndSwap({
        objectSha256: DIGEST_A,
        expectedChainHead: DIGEST_E,
        ...command,
      })).toBe("STALE_CHAIN_HEAD");
      expect(await store.compareAndSwap({
        objectSha256: DIGEST_A,
        expectedChainHead: registered.record!.identity.chain_head,
        nextIdentity: { ...command.nextIdentity, byte_count: 4 },
        transition: command.transition,
      })).toBe("INVALID_COMMAND");
      expect((await store.read(DIGEST_A))?.transitions).toHaveLength(0);
    });

    it("rejects illegal transitions and duplicate receipt IDs", async () => {
      const store = createStore();
      const registered = await store.register({ metadata, registeredAt: T0 });
      const retire = transition(registered.record!.identity, "RETIRED", DIGEST_D, T1);
      expect(await store.compareAndSwap({
        objectSha256: DIGEST_A,
        expectedChainHead: registered.record!.identity.chain_head,
        ...retire,
      })).toBe("COMMITTED");
      const afterRetire = (await store.read(DIGEST_A))!.identity;
      const resurrect = transition(afterRetire, "MATERIALIZING", DIGEST_E, T2);
      expect(await store.compareAndSwap({
        objectSha256: DIGEST_A,
        expectedChainHead: afterRetire.chain_head,
        ...resurrect,
      })).toBe("ILLEGAL_TRANSITION");

      const otherStore = createStore();
      const otherRegistered = await otherStore.register({ metadata, registeredAt: T0 });
      const degraded = transition(otherRegistered.record!.identity, "DEGRADED", DIGEST_D, T1);
      expect(await otherStore.compareAndSwap({
        objectSha256: DIGEST_A,
        expectedChainHead: otherRegistered.record!.identity.chain_head,
        ...degraded,
      })).toBe("COMMITTED");
      const degradedIdentity = (await otherStore.read(DIGEST_A))!.identity;
      const retry = transition(degradedIdentity, "MATERIALIZING", DIGEST_D, T2);
      expect(await otherStore.compareAndSwap({
        objectSha256: DIGEST_A,
        expectedChainHead: degradedIdentity.chain_head,
        ...retry,
      })).toBe("DUPLICATE_RECEIPT");
    });

    it("allows exactly one winner for concurrent writes at the same chain head", async () => {
      const store = createStore();
      const registered = await store.register({ metadata, registeredAt: T0 });
      const current = registered.record!.identity;
      const first = transition(current, "DEGRADED", DIGEST_D, T1);
      const second = transition(current, "QUARANTINED", DIGEST_E, T1);
      const results = await Promise.all([
        store.compareAndSwap({ objectSha256: DIGEST_A, expectedChainHead: current.chain_head, ...first }),
        store.compareAndSwap({ objectSha256: DIGEST_A, expectedChainHead: current.chain_head, ...second }),
      ]);
      expect(results.sort()).toEqual(["COMMITTED", "STALE_CHAIN_HEAD"]);
      expect((await store.read(DIGEST_A))?.transitions).toHaveLength(1);
    });

    it("recovers cold custody into hot custody once without rewriting transition history", async () => {
      const store = createStore();
      const registered = await store.register({ metadata, registeredAt: T0 });
      const { cold } = locations();
      const degraded = transition(
        registered.record!.identity,
        "DEGRADED",
        DIGEST_D,
        T1,
        { hot: null, cold },
      );
      expect(await store.compareAndSwap({
        objectSha256: DIGEST_A,
        expectedChainHead: registered.record!.identity.chain_head,
        ...degraded,
      })).toBe("COMMITTED");

      const degradedRecord = (await store.read(DIGEST_A))!;
      const restoredHot: HelixLocationReceipt = {
        ...locations().hot,
        etag: '"restored-hot-etag"',
        verified_at: T2,
      };
      const restored = recovery(
        degradedRecord.identity,
        cold,
        restoredHot,
        DIGEST_E,
        T2,
      );
      expect(await store.appendRecovery({
        objectSha256: DIGEST_A,
        expectedChainHead: degradedRecord.identity.chain_head,
        ...restored,
      })).toBe("COMMITTED");

      const recovered = (await store.read(DIGEST_A))!;
      expect(recovered.identity.state).toBe("MATERIALIZED_VERIFIED");
      expect(recovered.hot).toEqual(restoredHot);
      expect(recovered.cold).toEqual(cold);
      expect(recovered.transitions).toEqual([degraded.transition]);
      expect(recovered.recoveries).toEqual([restored.recovery]);

      expect(await store.appendRecovery({
        objectSha256: DIGEST_A,
        expectedChainHead: recovered.identity.chain_head,
        ...recovery(recovered.identity, cold, restoredHot, DIGEST_E, T2),
      })).toBe("DUPLICATE_RECEIPT");
    });

    it("returns append-only snapshots that callers cannot mutate", async () => {
      const store = createStore();
      const registered = await store.register({ metadata, registeredAt: T0 });
      const snapshot = await store.read(DIGEST_A);
      expect(() => (snapshot!.transitions as HelixTransitionReceipt[]).push({} as HelixTransitionReceipt)).toThrow();

      const command = transition(registered.record!.identity, "DEGRADED", DIGEST_D, T1);
      await store.compareAndSwap({
        objectSha256: DIGEST_A,
        expectedChainHead: registered.record!.identity.chain_head,
        ...command,
      });
      expect(snapshot?.transitions).toHaveLength(0);
      expect((await store.read(DIGEST_A))?.transitions).toHaveLength(1);
    });
  });
}

contract("MemoryHelixIdentityStore", () => new MemoryHelixIdentityStore());
