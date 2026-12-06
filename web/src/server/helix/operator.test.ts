// @vitest-environment node

import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { HelixError, helixObjectKey, type HelixDepositMetadata } from "./contracts";
import type { HelixIdentityCatalog, StoredHelixObject } from "./identity-store";
import { MemoryHelixIdentityStore } from "./memory-identity-store";
import { MemoryHelixObjectStore } from "./memory-object-store";
import type {
  HelixObjectCatalog,
  HelixObjectCatalogPage,
  HelixObjectCatalogRequest,
  HelixObjectPutRequest,
  HelixObjectReadRequest,
  HelixObjectStore,
} from "./object-store";
import { HelixColdRecoveryOperator, HelixReconciler } from "./operator";
import { ForgeHelixVault } from "./vault";

const BYTES = new TextEncoder().encode("operator-sealed-gift");
const DIGEST = `sha256:${createHash("sha256").update(BYTES).digest("hex")}`;
const RUN_ID = `sha256:${"d".repeat(64)}`;
const MAXIMUM_BYTES = 1_024;
const METADATA: HelixDepositMetadata = {
  object_sha256: DIGEST,
  byte_count: BYTES.byteLength,
  media_type: "application/vnd.wrentech.wren-gift",
  semantic_role: "wren-gift",
  run_id: RUN_ID,
  generation: 1,
  parent_object_sha256: null,
};

function clock(): () => string {
  let tick = 0;
  return () => new Date(Date.UTC(2026, 11, 6, 7, 0, tick++)).toISOString();
}

class CatalogAuthority implements HelixIdentityCatalog {
  readonly durability = "memory" as const;
  readonly inner = new MemoryHelixIdentityStore();
  readonly digests = new Set<string>();

  async register(command: Parameters<MemoryHelixIdentityStore["register"]>[0]) {
    this.digests.add(command.metadata.object_sha256);
    return this.inner.register(command);
  }
  read(digest: string) { return this.inner.read(digest); }
  compareAndSwap(command: Parameters<MemoryHelixIdentityStore["compareAndSwap"]>[0]) {
    return this.inner.compareAndSwap(command);
  }
  appendRecovery(command: Parameters<MemoryHelixIdentityStore["appendRecovery"]>[0]) {
    return this.inner.appendRecovery(command);
  }
  async listPage(request: { readonly afterObjectSha256: string | null; readonly limit: number }) {
    const sorted = [...this.digests].sort().filter((digest) => (
      request.afterObjectSha256 === null || digest > request.afterObjectSha256
    ));
    const selected = sorted.slice(0, request.limit);
    const records = (await Promise.all(selected.map((digest) => this.inner.read(digest))))
      .filter((record): record is StoredHelixObject => record !== null);
    return {
      records,
      nextCursor: sorted.length > selected.length ? selected.at(-1) ?? null : null,
    };
  }
}

class CatalogStore implements HelixObjectCatalog {
  readonly custodian;
  readonly provider;
  readonly keys = new Set<string>();
  failPut: HelixError | null = null;

  constructor(readonly inner: MemoryHelixObjectStore) {
    this.custodian = inner.custodian;
    this.provider = inner.provider;
  }
  async put(request: HelixObjectPutRequest) {
    if (this.failPut) throw this.failPut;
    const result = await this.inner.put(request);
    this.keys.add(result.object_key);
    return result;
  }
  read(request: HelixObjectReadRequest) { return this.inner.read(request); }
  async listPage(request: HelixObjectCatalogRequest): Promise<HelixObjectCatalogPage> {
    const sorted = [...this.keys].sort();
    const offset = request.cursor === null ? 0 : Number(request.cursor);
    const objectKeys = sorted.slice(offset, offset + request.limit);
    const next = offset + objectKeys.length;
    return { objectKeys, nextCursor: next < sorted.length ? String(next) : null };
  }
}

function fixture() {
  const now = clock();
  const authority = new CatalogAuthority();
  const hot = new CatalogStore(new MemoryHelixObjectStore({
    custodian: "hot",
    provider: "vercel-blob",
    maximumBytes: MAXIMUM_BYTES,
    now,
  }));
  const cold = new CatalogStore(new MemoryHelixObjectStore({
    custodian: "cold",
    provider: "s3-compatible",
    maximumBytes: MAXIMUM_BYTES,
    now,
  }));
  const vault = new ForgeHelixVault({ authority, hot, cold, maximumBytes: MAXIMUM_BYTES, now });
  return { authority, hot, cold, vault };
}

describe("Helix operator layer", () => {
  it("is dry-run by default, bounded, and repairs a degraded object only when asked", async () => {
    const f = fixture();
    f.cold.failPut = new HelixError("COLD_CUSTODY_FAILED", "offline");
    await expect(f.vault.deposit({ bytes: BYTES, metadata: METADATA })).rejects.toThrow();
    f.cold.failPut = null;
    const operator = new HelixReconciler({ ...f, maximumBytes: MAXIMUM_BYTES });

    const preview = await operator.run({ pageSize: 1, maxObjects: 10 });
    expect(preview.dry_run).toBe(true);
    expect(preview.objects).toEqual([expect.objectContaining({
      object_sha256: DIGEST,
      authority_state: "DEGRADED",
      action: "WOULD_REPAIR",
    })]);
    expect((await f.authority.read(DIGEST))?.identity.state).toBe("DEGRADED");

    const degraded = await f.authority.read(DIGEST);
    if (!degraded) throw new Error("degraded fixture missing");
    const repaired = await operator.run({
      pageSize: 1,
      maxObjects: 10,
      repair: {
        objectSha256: DIGEST,
        expectedChainHead: degraded.identity.chain_head,
      },
    });
    expect(repaired.objects[0]).toMatchObject({ action: "REPAIRED", authority_state: "MATERIALIZED_VERIFIED" });
    expect((await f.authority.read(DIGEST))?.identity.state).toBe("MATERIALIZED_VERIFIED");
  });

  it("reports store orphans without exposing provider URLs or credentials", async () => {
    const f = fixture();
    f.hot.keys.add(helixObjectKey(`sha256:${"a".repeat(64)}`));
    const report = await new HelixReconciler({ ...f, maximumBytes: MAXIMUM_BYTES })
      .run({ pageSize: 10, maxObjects: 10 });
    expect(report.orphans).toEqual([{
      custodian: "hot",
      object_key: helixObjectKey(`sha256:${"a".repeat(64)}`),
    }]);
    expect(JSON.stringify(report)).not.toMatch(/https?:|token|secret|bucket/i);
  });

  it("requires the exact digest and chain head before cold recovery mutates anything", async () => {
    const f = fixture();
    await f.vault.deposit({ bytes: BYTES, metadata: METADATA });
    const record = await f.authority.read(DIGEST);
    if (!record) throw new Error("fixture record missing");
    f.hot.inner.harness.remove(helixObjectKey(DIGEST));
    const recovery = new HelixColdRecoveryOperator({ ...f, maximumBytes: MAXIMUM_BYTES });

    await expect(recovery.run({
      objectSha256: DIGEST,
      expectedChainHead: `sha256:${"0".repeat(64)}`,
      dryRun: false,
    })).rejects.toThrow(/chain head/i);
    const preview = await recovery.run({
      objectSha256: DIGEST,
      expectedChainHead: record.identity.chain_head,
      dryRun: true,
    });
    expect(preview.action).toBe("WOULD_RECOVER_HOT");
    expect((await f.authority.read(DIGEST))?.recoveries).toHaveLength(0);

    const restored = await recovery.run({
      objectSha256: DIGEST,
      expectedChainHead: record.identity.chain_head,
      dryRun: false,
    });
    expect(restored.action).toBe("RECOVERED_HOT");
    expect(restored.receipt_id).toMatch(/^sha256:[0-9a-f]{64}$/u);
    expect((await f.authority.read(DIGEST))?.recoveries).toHaveLength(1);
  });
});
