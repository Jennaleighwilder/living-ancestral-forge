import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { HelixError, helixObjectKey } from "./contracts";
import type { HelixObjectCatalog } from "./object-store";
import {
  MemoryHelixObjectStore,
  type MemoryHelixObjectStoreHarness,
} from "./memory-object-store";

const NOW = "2026-12-06T02:00:00.000Z";
const encoder = new TextEncoder();
const BYTES = encoder.encode("gift");
const DIGEST = `sha256:${createHash("sha256").update(BYTES).digest("hex")}`;

function expectHelixError(code: HelixError["code"]): (error: unknown) => boolean {
  return (error) => error instanceof HelixError && error.code === code;
}

function contract(
  name: string,
  createStore: (maximumBytes?: number) => {
    store: HelixObjectCatalog;
    harness: MemoryHelixObjectStoreHarness;
  },
): void {
  describe(name, () => {
    it("creates one digest-derived immutable object and reads it privately", async () => {
      const { store } = createStore();
      const location = await store.put({
        bytes: BYTES,
        objectSha256: DIGEST,
        byteCount: BYTES.byteLength,
        mediaType: "application/vnd.wrentech.wren-gift",
      });
      expect(location).toMatchObject({
        schema: "helix.location/v1",
        custodian: "hot",
        provider: "vercel-blob",
        object_key: helixObjectKey(DIGEST),
        payload_sha256: DIGEST,
        byte_count: BYTES.byteLength,
        verified_at: NOW,
      });
      expect(Array.from(await store.read({
        objectSha256: DIGEST,
        byteCount: BYTES.byteLength,
      }))).toEqual(Array.from(BYTES));
    });

    it("lists only canonical object keys through a bounded page", async () => {
      const { store } = createStore();
      await store.put({
        bytes: BYTES,
        objectSha256: DIGEST,
        byteCount: BYTES.byteLength,
        mediaType: "application/vnd.wrentech.wren-gift",
      });
      await expect(store.listPage({ cursor: null, limit: 1 })).resolves.toEqual({
        objectKeys: [helixObjectKey(DIGEST)],
        nextCursor: null,
      });
    });

    it("treats an identical create-once retry as idempotent", async () => {
      const { store } = createStore();
      const request = {
        bytes: BYTES,
        objectSha256: DIGEST,
        byteCount: BYTES.byteLength,
        mediaType: "application/vnd.wrentech.wren-gift",
      } as const;
      const first = await store.put(request);
      const retry = await store.put(request);
      expect(retry).toEqual(first);
    });

    it("rejects a conflicting object already occupying the digest key", async () => {
      const { store, harness } = createStore();
      harness.seedRaw(helixObjectKey(DIGEST), encoder.encode("evil"), {
        contentType: "application/octet-stream",
        etag: '"wrong"',
      });
      await expect(store.put({
        bytes: BYTES,
        objectSha256: DIGEST,
        byteCount: BYTES.byteLength,
        mediaType: "application/vnd.wrentech.wren-gift",
      })).rejects.toSatisfy(expectHelixError("OBJECT_CONFLICT"));
    });

    it("rejects missing and corrupted reads", async () => {
      const { store, harness } = createStore();
      await expect(store.read({
        objectSha256: DIGEST,
        byteCount: BYTES.byteLength,
      })).rejects.toSatisfy(expectHelixError("OBJECT_MISSING"));

      await store.put({
        bytes: BYTES,
        objectSha256: DIGEST,
        byteCount: BYTES.byteLength,
        mediaType: "application/vnd.wrentech.wren-gift",
      });
      harness.tamper(helixObjectKey(DIGEST), encoder.encode("evil"));
      await expect(store.read({
        objectSha256: DIGEST,
        byteCount: BYTES.byteLength,
      })).rejects.toSatisfy(expectHelixError("OBJECT_CORRUPT"));
    });

    it("rejects dishonest digest, size, and oversized payloads before storage", async () => {
      const { store: ordinary, harness } = createStore();
      await expect(ordinary.put({
        bytes: BYTES,
        objectSha256: `sha256:${"f".repeat(64)}`,
        byteCount: BYTES.byteLength,
        mediaType: "application/vnd.wrentech.wren-gift",
      })).rejects.toSatisfy(expectHelixError("INVALID_DIGEST"));
      await expect(ordinary.put({
        bytes: BYTES,
        objectSha256: DIGEST,
        byteCount: BYTES.byteLength + 1,
        mediaType: "application/vnd.wrentech.wren-gift",
      })).rejects.toSatisfy(expectHelixError("INVALID_METADATA"));
      expect(harness.size).toBe(0);

      const { store: tiny } = createStore(BYTES.byteLength - 1);
      await expect(tiny.put({
        bytes: BYTES,
        objectSha256: DIGEST,
        byteCount: BYTES.byteLength,
        mediaType: "application/vnd.wrentech.wren-gift",
      })).rejects.toSatisfy(expectHelixError("OBJECT_TOO_LARGE"));
    });
  });
}

contract("MemoryHelixObjectStore", (maximumBytes = 32) => {
  const memory = new MemoryHelixObjectStore({
    custodian: "hot",
    provider: "vercel-blob",
    maximumBytes,
    now: () => NOW,
  });
  return { store: memory, harness: memory.harness };
});
