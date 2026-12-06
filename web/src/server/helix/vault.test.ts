import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  HelixError,
  helixObjectKey,
  type HelixDepositMetadata,
} from "./contracts";
import type {
  HelixIdentityStore,
  HelixRegisterCommand,
  HelixRegisterResult,
  HelixRecoveryCommand,
  HelixRecoveryResult,
  HelixTransitionCommand,
  HelixTransitionResult,
  StoredHelixObject,
} from "./identity-store";
import { MemoryHelixIdentityStore } from "./memory-identity-store";
import {
  MemoryHelixObjectStore,
  type MemoryHelixObjectStoreHarness,
} from "./memory-object-store";
import type {
  HelixObjectPutRequest,
  HelixObjectReadRequest,
  HelixObjectStore,
} from "./object-store";
import { ForgeHelixVault } from "./vault";

const BYTES = new TextEncoder().encode("sealed-gift");
const DIGEST = `sha256:${createHash("sha256").update(BYTES).digest("hex")}`;
const RUN_ID = `sha256:${"b".repeat(64)}`;
const MAXIMUM_BYTES = 64;

const metadata: HelixDepositMetadata = {
  object_sha256: DIGEST,
  byte_count: BYTES.byteLength,
  media_type: "application/vnd.wrentech.wren-gift",
  semantic_role: "wren-gift",
  run_id: RUN_ID,
  generation: 0,
  parent_object_sha256: null,
};

function clock(startAt = 0): () => string {
  let tick = startAt;
  return () => new Date(Date.UTC(2026, 11, 6, 3, 0, tick++)).toISOString();
}

interface Fixture {
  authority: MemoryHelixIdentityStore;
  hot: MemoryHelixObjectStore;
  cold: MemoryHelixObjectStore;
  hotHarness: MemoryHelixObjectStoreHarness;
  coldHarness: MemoryHelixObjectStoreHarness;
  vault: ForgeHelixVault;
}

function fixture(overrides: {
  authority?: HelixIdentityStore;
  hot?: HelixObjectStore;
  cold?: HelixObjectStore;
  maximumBytes?: number;
} = {}): Fixture {
  const authority = new MemoryHelixIdentityStore();
  const now = clock();
  const hot = new MemoryHelixObjectStore({
    custodian: "hot",
    provider: "vercel-blob",
    maximumBytes: MAXIMUM_BYTES,
    now,
  });
  const cold = new MemoryHelixObjectStore({
    custodian: "cold",
    provider: "s3-compatible",
    maximumBytes: MAXIMUM_BYTES,
    now,
  });
  return {
    authority,
    hot,
    cold,
    hotHarness: hot.harness,
    coldHarness: cold.harness,
    vault: new ForgeHelixVault({
      authority: overrides.authority ?? authority,
      hot: overrides.hot ?? hot,
      cold: overrides.cold ?? cold,
      maximumBytes: overrides.maximumBytes ?? MAXIMUM_BYTES,
      now,
    }),
  };
}

class SwitchableStore implements HelixObjectStore {
  readonly custodian;
  readonly provider;
  failPut: HelixError | null = null;
  failRead: HelixError | null = null;

  constructor(private readonly inner: HelixObjectStore) {
    this.custodian = inner.custodian;
    this.provider = inner.provider;
  }

  async put(request: HelixObjectPutRequest) {
    if (this.failPut) throw this.failPut;
    return this.inner.put(request);
  }

  async read(request: HelixObjectReadRequest) {
    if (this.failRead) throw this.failRead;
    return this.inner.read(request);
  }
}

class FailOnceAuthority implements HelixIdentityStore {
  readonly durability = "durable" as const;
  private failed = false;

  constructor(private readonly inner: HelixIdentityStore) {}
  register(command: HelixRegisterCommand): Promise<HelixRegisterResult> {
    return this.inner.register(command);
  }
  read(objectSha256: string): Promise<StoredHelixObject | null> {
    return this.inner.read(objectSha256);
  }
  compareAndSwap(command: HelixTransitionCommand): Promise<HelixTransitionResult> {
    if (!this.failed && command.nextIdentity.state === "MATERIALIZED_VERIFIED") {
      this.failed = true;
      return Promise.resolve("INVALID_COMMAND");
    }
    return this.inner.compareAndSwap(command);
  }
  appendRecovery(command: HelixRecoveryCommand): Promise<HelixRecoveryResult> {
    return this.inner.appendRecovery(command);
  }
}

function expectCode(code: HelixError["code"]): (error: unknown) => boolean {
  return (error) => error instanceof HelixError && error.code === code;
}

describe("ForgeHelixVault", () => {
  it("commits dual custody only after both byte-verified stores agree", async () => {
    const f = fixture();
    const result = await f.vault.deposit({ bytes: BYTES, metadata });
    expect(result.identity.state).toBe("MATERIALIZED_VERIFIED");
    const record = await f.authority.read(DIGEST);
    expect(record?.identity).toEqual(result.identity);
    expect(record?.hot?.payload_sha256).toBe(DIGEST);
    expect(record?.cold?.payload_sha256).toBe(DIGEST);
    expect(record?.transitions).toHaveLength(1);
    expect(Array.from(await f.vault.read(DIGEST))).toEqual(Array.from(BYTES));
  });

  it("reconciles concurrent identical deposits to one authority transition", async () => {
    const f = fixture();
    const [first, second] = await Promise.all([
      f.vault.deposit({ bytes: BYTES, metadata }),
      f.vault.deposit({ bytes: BYTES, metadata }),
    ]);
    expect(first.identity.chain_head).toBe(second.identity.chain_head);
    expect((await f.authority.read(DIGEST))?.transitions).toHaveLength(1);
  });

  it("rejects metadata conflicts and oversize input before provider writes", async () => {
    const f = fixture({ maximumBytes: BYTES.byteLength - 1 });
    await expect(f.vault.deposit({ bytes: BYTES, metadata }))
      .rejects.toSatisfy(expectCode("OBJECT_TOO_LARGE"));
    expect(f.hotHarness.size).toBe(0);
    expect(f.coldHarness.size).toBe(0);
    expect(await f.authority.read(DIGEST)).toBeNull();

    const ordinary = fixture();
    await ordinary.vault.deposit({ bytes: BYTES, metadata });
    await expect(ordinary.vault.deposit({
      bytes: BYTES,
      metadata: { ...metadata, media_type: "application/octet-stream" },
    })).rejects.toSatisfy(expectCode("OBJECT_CONFLICT"));
  });

  it("records one-custodian failures as ineligible states and resumes without rewriting bytes", async () => {
    const base = fixture();
    const cold = new SwitchableStore(base.cold);
    cold.failPut = new HelixError("COLD_CUSTODY_FAILED", "offline");
    const vault = new ForgeHelixVault({
      authority: base.authority,
      hot: base.hot,
      cold,
      maximumBytes: MAXIMUM_BYTES,
      now: clock(100),
    });
    await expect(vault.deposit({ bytes: BYTES, metadata }))
      .rejects.toSatisfy(expectCode("COLD_CUSTODY_FAILED"));
    expect((await base.authority.read(DIGEST))?.identity.state).toBe("DEGRADED");
    expect(base.hotHarness.size).toBe(1);
    expect(base.coldHarness.size).toBe(0);

    cold.failPut = null;
    await expect(vault.deposit({ bytes: BYTES, metadata }))
      .resolves.toMatchObject({ identity: { state: "MATERIALIZED_VERIFIED" } });
    expect(base.hotHarness.size).toBe(1);
    expect(base.coldHarness.size).toBe(1);
  });

  it("records cold-only custody as REMOTE_ONLY and leaves total write failure REGISTERED", async () => {
    const base = fixture();
    const hot = new SwitchableStore(base.hot);
    hot.failPut = new HelixError("HOT_CUSTODY_FAILED", "offline");
    const vault = new ForgeHelixVault({
      authority: base.authority,
      hot,
      cold: base.cold,
      maximumBytes: MAXIMUM_BYTES,
      now: clock(),
    });
    await expect(vault.deposit({ bytes: BYTES, metadata }))
      .rejects.toSatisfy(expectCode("HOT_CUSTODY_FAILED"));
    expect((await base.authority.read(DIGEST))?.identity.state).toBe("REMOTE_ONLY");
    expect(base.hotHarness.size).toBe(0);
    expect(base.coldHarness.size).toBe(1);
    hot.failPut = null;
    await expect(vault.deposit({ bytes: BYTES, metadata }))
      .resolves.toMatchObject({ identity: { state: "MATERIALIZED_VERIFIED" } });
    expect(base.hotHarness.size).toBe(1);
    expect(base.coldHarness.size).toBe(1);

    const empty = fixture();
    const failedHot = new SwitchableStore(empty.hot);
    const failedCold = new SwitchableStore(empty.cold);
    failedHot.failPut = new HelixError("HOT_CUSTODY_FAILED", "offline");
    failedCold.failPut = new HelixError("COLD_CUSTODY_FAILED", "offline");
    const failedVault = new ForgeHelixVault({
      authority: empty.authority,
      hot: failedHot,
      cold: failedCold,
      maximumBytes: MAXIMUM_BYTES,
      now: clock(),
    });
    await expect(failedVault.deposit({ bytes: BYTES, metadata }))
      .rejects.toSatisfy(expectCode("HOT_CUSTODY_FAILED"));
    expect((await empty.authority.read(DIGEST))?.identity.state).toBe("REGISTERED");
  });

  it("leaves verified immutable objects for retry after an authority commit failure", async () => {
    const base = fixture();
    const authority = new FailOnceAuthority(base.authority);
    const vault = new ForgeHelixVault({
      authority,
      hot: base.hot,
      cold: base.cold,
      maximumBytes: MAXIMUM_BYTES,
      now: clock(),
    });
    await expect(vault.deposit({ bytes: BYTES, metadata }))
      .rejects.toSatisfy(expectCode("IDENTITY_NOT_DURABLE"));
    expect(base.hotHarness.size).toBe(1);
    expect(base.coldHarness.size).toBe(1);
    await expect(vault.deposit({ bytes: BYTES, metadata }))
      .resolves.toMatchObject({ identity: { state: "MATERIALIZED_VERIFIED" } });
  });

  it("restores a missing hot object from verified cold custody and appends recovery history", async () => {
    const f = fixture();
    await f.vault.deposit({ bytes: BYTES, metadata });
    f.hotHarness.remove(helixObjectKey(DIGEST));
    expect(Array.from(await f.vault.read(DIGEST))).toEqual(Array.from(BYTES));
    const record = await f.authority.read(DIGEST);
    expect(record?.identity.state).toBe("MATERIALIZED_VERIFIED");
    expect(record?.transitions.map((receipt) => receipt.to_state)).toEqual([
      "MATERIALIZED_VERIFIED",
      "REMOTE_ONLY",
    ]);
    expect(record?.recoveries).toHaveLength(1);
    expect(f.hotHarness.size).toBe(1);
  });

  it("quarantines corrupt hot custody instead of violating immutable storage", async () => {
    const f = fixture();
    await f.vault.deposit({ bytes: BYTES, metadata });
    f.hotHarness.tamper(helixObjectKey(DIGEST), new TextEncoder().encode("corrupt"));
    await expect(f.vault.read(DIGEST)).rejects.toSatisfy(expectCode("OBJECT_QUARANTINED"));
    expect((await f.authority.read(DIGEST))?.identity.state).toBe("QUARANTINED");
  });

  it("quarantines when both hot and cold evidence are unavailable", async () => {
    const f = fixture();
    await f.vault.deposit({ bytes: BYTES, metadata });
    f.hotHarness.remove(helixObjectKey(DIGEST));
    f.coldHarness.remove(helixObjectKey(DIGEST));
    await expect(f.vault.read(DIGEST)).rejects.toSatisfy(expectCode("OBJECT_QUARANTINED"));
    expect((await f.authority.read(DIGEST))?.identity.state).toBe("QUARANTINED");
  });

  it("quarantines corrupt cold recovery evidence", async () => {
    const f = fixture();
    await f.vault.deposit({ bytes: BYTES, metadata });
    f.hotHarness.remove(helixObjectKey(DIGEST));
    f.coldHarness.tamper(helixObjectKey(DIGEST), new TextEncoder().encode("corrupt"));
    await expect(f.vault.read(DIGEST)).rejects.toSatisfy(expectCode("OBJECT_QUARANTINED"));
    expect((await f.authority.read(DIGEST))?.identity.state).toBe("QUARANTINED");
  });

  it("re-reads a restored hot object before appending recovery or releasing bytes", async () => {
    const base = fixture();
    await base.vault.deposit({ bytes: BYTES, metadata });
    base.hotHarness.remove(helixObjectKey(DIGEST));
    const lyingHot = new SwitchableStore(base.hot);
    lyingHot.failRead = new HelixError("OBJECT_MISSING", "still missing");
    const vault = new ForgeHelixVault({
      authority: base.authority,
      hot: lyingHot,
      cold: base.cold,
      maximumBytes: MAXIMUM_BYTES,
      now: clock(100),
    });
    await expect(vault.read(DIGEST)).rejects.toSatisfy(expectCode("OBJECT_QUARANTINED"));
    const record = await base.authority.read(DIGEST);
    expect(record?.identity.state).toBe("QUARANTINED");
    expect(record?.recoveries).toHaveLength(0);
  });
});
