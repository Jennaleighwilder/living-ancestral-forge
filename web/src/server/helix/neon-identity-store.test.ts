import { describe, expect, it } from "vitest";

import {
  computeIdentityRungChainHead,
  helixObjectKey,
  type HelixDepositMetadata,
  type HelixLocationReceipt,
  type HelixObjectIdentity,
  type HelixRecoveryReceipt,
  type HelixTransitionReceipt,
} from "./contracts";
import { createRegisteredObject, type HelixSqlQuery } from "./identity-store";
import {
  HELIX_SCHEMA_STATEMENTS,
  NeonHelixIdentityStore,
} from "./neon-identity-store";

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

function custody(): { hot: HelixLocationReceipt; cold: HelixLocationReceipt } {
  const common = {
    schema: "helix.location/v1" as const,
    object_key: helixObjectKey(DIGEST_A),
    payload_sha256: DIGEST_A,
    byte_count: 3,
    version_id: null,
    verified_at: T1,
  };
  return {
    hot: { ...common, custodian: "hot", provider: "vercel-blob", etag: '"hot"' },
    cold: {
      ...common,
      custodian: "cold",
      provider: "s3-compatible",
      etag: '"cold"',
      version_id: "cold-v1",
    },
  };
}

function verifiedTransition(current: HelixObjectIdentity): {
  nextIdentity: HelixObjectIdentity;
  transition: HelixTransitionReceipt;
} {
  const { hot, cold } = custody();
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
    hot,
    cold,
    state: "MATERIALIZED_VERIFIED",
    issued_at: T1,
  });
  return {
    nextIdentity: {
      ...current,
      state: "MATERIALIZED_VERIFIED",
      chain_head: chainHead,
      updated_at: T1,
    },
    transition: {
      schema: "helix.transition/v1",
      receipt_id: DIGEST_D,
      object_sha256: DIGEST_A,
      prior_chain_head: current.chain_head,
      chain_head: chainHead,
      from_state: "REGISTERED",
      to_state: "MATERIALIZED_VERIFIED",
      hot,
      cold,
      issued_at: T1,
    },
  };
}

function degradedTransition(current: HelixObjectIdentity): {
  nextIdentity: HelixObjectIdentity;
  transition: HelixTransitionReceipt;
} {
  const { cold } = custody();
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
    hot: null,
    cold,
    state: "DEGRADED",
    issued_at: T1,
  });
  return {
    nextIdentity: { ...current, state: "DEGRADED", chain_head: chainHead, updated_at: T1 },
    transition: {
      schema: "helix.transition/v1",
      receipt_id: DIGEST_D,
      object_sha256: current.object_sha256,
      prior_chain_head: current.chain_head,
      chain_head: chainHead,
      from_state: current.state,
      to_state: "DEGRADED",
      hot: null,
      cold,
      issued_at: T1,
    },
  };
}

function recoveredCommand(current: HelixObjectIdentity): {
  nextIdentity: HelixObjectIdentity;
  recovery: HelixRecoveryReceipt;
} {
  const { hot, cold } = custody();
  const restoredHot = { ...hot, etag: '"restored"', verified_at: T2 };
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
    hot: restoredHot,
    cold,
    state: "MATERIALIZED_VERIFIED",
    issued_at: T2,
  });
  return {
    nextIdentity: {
      ...current,
      state: "MATERIALIZED_VERIFIED",
      chain_head: chainHead,
      updated_at: T2,
    },
    recovery: {
      schema: "helix.recovery/v1",
      receipt_id: DIGEST_E,
      object_sha256: current.object_sha256,
      prior_chain_head: current.chain_head,
      chain_head: chainHead,
      source: "cold",
      restored: "hot",
      source_location: cold,
      restored_location: restoredHot,
      recovered_at: T2,
    },
  };
}

describe("NeonHelixIdentityStore", () => {
  it("defines durable objects, append-only evidence, and row-locked CAS", () => {
    const sql = HELIX_SCHEMA_STATEMENTS.join("\n");
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS helix_v1_objects");
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS helix_v1_semantic_bindings");
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS helix_v1_locations");
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS helix_v1_transitions");
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS helix_v1_recoveries");
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS helix_v1_receipt_registry");
    expect(sql).toContain("FOR UPDATE");
    expect(sql).toContain("helix_v1_compare_and_append");
    expect(sql).toContain("helix_v1_append_recovery");
    expect(sql).toContain("authority_receipt_id");
    expect(sql).toContain("FOREIGN KEY (authority_receipt_id, receipt_kind)");
    expect(sql.match(/FOREIGN KEY \(receipt_id, receipt_kind\)/g)?.length).toBe(2);
    expect(sql).toContain("helix_v1_register");
    expect(sql.match(/BEFORE UPDATE OR DELETE/g)?.length).toBeGreaterThanOrEqual(5);
    expect(sql).not.toMatch(/DROP TABLE|TRUNCATE/u);
  });

  it("runs every migration statement in order", async () => {
    const statements: string[] = [];
    const query: HelixSqlQuery = async (statement) => {
      statements.push(statement);
      return [];
    };
    await new NeonHelixIdentityStore(query).migrate();
    expect(statements).toEqual([...HELIX_SCHEMA_STATEMENTS]);
  });

  it("registers with parameters and returns a strict stored record", async () => {
    const calls: Array<{ statement: string; parameters: readonly unknown[] }> = [];
    const query: HelixSqlQuery = async (statement, parameters = []) => {
      calls.push({ statement, parameters });
      return [{ result: "CREATED" }];
    };
    const store = new NeonHelixIdentityStore(query);
    const result = await store.register({ metadata, registeredAt: T0 });
    expect(result.status).toBe("CREATED");
    expect(result.record?.identity.object_sha256).toBe(DIGEST_A);
    expect(calls).toHaveLength(1);
    expect(calls[0].statement).toContain("helix_v1_register");
    expect(calls[0].parameters).toContain(DIGEST_A);
  });

  it("parses one object with ordered transition and recovery history", async () => {
    const registered = createRegisteredObject({ metadata, registeredAt: T0 });
    const command = verifiedTransition(registered.identity);
    const query: HelixSqlQuery = async () => [{
      identity_json: command.nextIdentity,
      hot_json: command.transition.hot,
      cold_json: command.transition.cold,
      transitions: [command.transition],
      recoveries: [],
    }];
    const record = await new NeonHelixIdentityStore(query).read(DIGEST_A);
    expect(record?.identity).toEqual(command.nextIdentity);
    expect(record?.transitions).toEqual([command.transition]);
    expect(record?.hot).toEqual(command.transition.hot);
    expect(() => (record!.transitions as HelixTransitionReceipt[]).push(command.transition)).toThrow();
  });

  it("lists a bounded authority page in canonical digest order", async () => {
    const registered = createRegisteredObject({ metadata, registeredAt: T0 });
    const calls: Array<{ statement: string; parameters: readonly unknown[] }> = [];
    const query: HelixSqlQuery = async (statement, parameters = []) => {
      calls.push({ statement, parameters });
      if (statement.includes("ORDER BY object_sha256")) {
        return [{ object_sha256: DIGEST_A }, { object_sha256: DIGEST_B }];
      }
      return [{
        identity_json: registered.identity,
        hot_json: null,
        cold_json: null,
        transitions: [],
        recoveries: [],
      }];
    };
    const page = await new NeonHelixIdentityStore(query).listPage({
      afterObjectSha256: null,
      limit: 1,
    });
    expect(page).toEqual({ records: [registered], nextCursor: DIGEST_A });
    expect(calls[0].parameters).toEqual([null, 2]);
  });

  it("validates a command before invoking the durable CAS function", async () => {
    const registered = createRegisteredObject({ metadata, registeredAt: T0 });
    const command = verifiedTransition(registered.identity);
    const calls: Array<{ statement: string; parameters: readonly unknown[] }> = [];
    const query: HelixSqlQuery = async (statement, parameters = []) => {
      calls.push({ statement, parameters });
      if (statement.includes("FROM helix_v1_objects")) {
        return [{
          identity_json: registered.identity,
          hot_json: null,
          cold_json: null,
          transitions: [],
          recoveries: [],
        }];
      }
      return [{ result: "COMMITTED" }];
    };
    const result = await new NeonHelixIdentityStore(query).compareAndSwap({
      objectSha256: DIGEST_A,
      expectedChainHead: registered.identity.chain_head,
      ...command,
    });
    expect(result).toBe("COMMITTED");
    expect(calls).toHaveLength(2);
    expect(calls[1].statement).toContain("helix_v1_compare_and_append");
    expect(calls[1].parameters).toContain(command.transition.receipt_id);
    expect(calls[1].parameters).toContain(JSON.stringify(command.transition.hot));
    expect(calls[1].parameters).toContain(JSON.stringify(command.transition.cold));
  });

  it("appends one validated recovery through the row-locked durable function", async () => {
    const registered = createRegisteredObject({ metadata, registeredAt: T0 });
    const degraded = degradedTransition(registered.identity);
    const command = recoveredCommand(degraded.nextIdentity);
    const calls: Array<{ statement: string; parameters: readonly unknown[] }> = [];
    const query: HelixSqlQuery = async (statement, parameters = []) => {
      calls.push({ statement, parameters });
      if (statement.includes("FROM helix_v1_objects")) {
        return [{
          identity_json: degraded.nextIdentity,
          hot_json: null,
          cold_json: degraded.transition.cold,
          transitions: [degraded.transition],
          recoveries: [],
        }];
      }
      return [{ result: "COMMITTED" }];
    };
    const result = await new NeonHelixIdentityStore(query).appendRecovery({
      objectSha256: DIGEST_A,
      expectedChainHead: degraded.nextIdentity.chain_head,
      ...command,
    });
    expect(result).toBe("COMMITTED");
    expect(calls).toHaveLength(2);
    expect(calls[1].statement).toContain("helix_v1_append_recovery");
    expect(calls[1].parameters).toContain(command.recovery.receipt_id);
    expect(calls[1].parameters).toContain(JSON.stringify(command.recovery.source_location));
    expect(calls[1].parameters).toContain(JSON.stringify(command.recovery.restored_location));
  });
});
