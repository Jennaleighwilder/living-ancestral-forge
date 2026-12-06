import { createHash } from "node:crypto";

import { BlobPreconditionFailedError } from "@vercel/blob";
import { describe, expect, it } from "vitest";

import { HelixError, helixObjectKey } from "./contracts";
import {
  VercelBlobHelixStore,
  type HelixBlobClient,
  type HelixBlobGetResult,
  type HelixBlobListResult,
  type HelixBlobPutOptions,
} from "./vercel-blob-store";

const NOW = "2026-12-06T02:15:00.000Z";
const BYTES = new TextEncoder().encode("gift");
const DIGEST = `sha256:${createHash("sha256").update(BYTES).digest("hex")}`;
const KEY = helixObjectKey(DIGEST);

function stream(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

function getResult(bytes = BYTES, overrides: Partial<HelixBlobGetResult["blob"]> = {}): HelixBlobGetResult {
  return {
    statusCode: 200,
    stream: stream(bytes),
    blob: {
      pathname: KEY,
      contentType: "application/vnd.wrentech.wren-gift",
      size: bytes.byteLength,
      etag: '"blob-etag"',
      uploadedAt: new Date(NOW),
      ...overrides,
    },
  };
}

function request() {
  return {
    bytes: BYTES,
    objectSha256: DIGEST,
    byteCount: BYTES.byteLength,
    mediaType: "application/vnd.wrentech.wren-gift",
  } as const;
}

function expectCode(code: HelixError["code"]): (error: unknown) => boolean {
  return (error) => error instanceof HelixError && error.code === code;
}

describe("VercelBlobHelixStore", () => {
  it("creates a private immutable blob and verifies an origin read before receipt", async () => {
    const calls: Array<{ method: string; pathname: string; options: unknown }> = [];
    const client: HelixBlobClient = {
      async put(pathname, body, options) {
        calls.push({ method: "put", pathname, options });
        expect(Array.from(body)).toEqual(Array.from(BYTES));
        return {
          pathname,
          contentType: request().mediaType,
          etag: '"blob-etag"',
        };
      },
      async get(pathname, options) {
        calls.push({ method: "get", pathname, options });
        return getResult();
      },
    };
    const store = new VercelBlobHelixStore({ client, maximumBytes: 32, now: () => NOW });
    const location = await store.put(request());
    expect(calls).toEqual([
      {
        method: "put",
        pathname: KEY,
        options: {
          access: "private",
          addRandomSuffix: false,
          allowOverwrite: false,
          contentType: request().mediaType,
          maximumSizeInBytes: 32,
        } satisfies HelixBlobPutOptions,
      },
      { method: "get", pathname: KEY, options: { access: "private", useCache: false } },
    ]);
    expect(location).toMatchObject({
      custodian: "hot",
      provider: "vercel-blob",
      object_key: KEY,
      payload_sha256: DIGEST,
      etag: '"blob-etag"',
      version_id: null,
    });
  });

  it("treats a precondition conflict as idempotent only after a verified private read", async () => {
    const client: HelixBlobClient = {
      async put() {
        throw new BlobPreconditionFailedError();
      },
      async get() {
        return getResult();
      },
    };
    const store = new VercelBlobHelixStore({ client, maximumBytes: 32, now: () => NOW });
    await expect(store.put(request())).resolves.toMatchObject({ payload_sha256: DIGEST });

    const corruptClient: HelixBlobClient = {
      ...client,
      async get() {
        return getResult(new TextEncoder().encode("evil"));
      },
    };
    await expect(new VercelBlobHelixStore({
      client: corruptClient,
      maximumBytes: 32,
      now: () => NOW,
    }).put(request())).rejects.toSatisfy(expectCode("OBJECT_CONFLICT"));
  });

  it("rejects provider pathname or metadata drift", async () => {
    const client: HelixBlobClient = {
      async put(pathname, _body, options) {
        return { pathname: `${pathname}-wrong`, contentType: options.contentType, etag: '"blob-etag"' };
      },
      async get() {
        return getResult();
      },
    };
    await expect(new VercelBlobHelixStore({
      client,
      maximumBytes: 32,
      now: () => NOW,
    }).put(request())).rejects.toSatisfy(expectCode("HOT_CUSTODY_FAILED"));

    const metadataDrift: HelixBlobClient = {
      async put(pathname, _body, options) {
        return { pathname, contentType: options.contentType, etag: '"blob-etag"' };
      },
      async get() {
        return getResult(BYTES, { size: BYTES.byteLength + 1 });
      },
    };
    await expect(new VercelBlobHelixStore({
      client: metadataDrift,
      maximumBytes: 32,
      now: () => NOW,
    }).put(request())).rejects.toSatisfy(expectCode("OBJECT_CORRUPT"));
  });

  it("fails closed on missing objects and bounded-read overflow", async () => {
    const missing: HelixBlobClient = {
      async put() { throw new Error("unused"); },
      async get() { return null; },
    };
    const store = new VercelBlobHelixStore({ client: missing, maximumBytes: 4, now: () => NOW });
    await expect(store.read({ objectSha256: DIGEST, byteCount: BYTES.byteLength }))
      .rejects.toSatisfy(expectCode("OBJECT_MISSING"));

    const oversized: HelixBlobClient = {
      ...missing,
      async get() {
        return getResult(new TextEncoder().encode("12345"), {
          size: BYTES.byteLength,
          contentType: request().mediaType,
        });
      },
    };
    await expect(new VercelBlobHelixStore({
      client: oversized,
      maximumBytes: 4,
      now: () => NOW,
    }).read({ objectSha256: DIGEST, byteCount: BYTES.byteLength }))
      .rejects.toSatisfy(expectCode("OBJECT_TOO_LARGE"));
  });

  it("lists only the Helix prefix with bounded pagination", async () => {
    const client: HelixBlobClient = {
      async put() { throw new Error("unused"); },
      async get() { throw new Error("unused"); },
      async list(options): Promise<HelixBlobListResult> {
        expect(options).toEqual({ prefix: "helix/v1/sha256/", limit: 2, cursor: "next" });
        return { pathnames: [KEY], cursor: "after", hasMore: true };
      },
    };
    const store = new VercelBlobHelixStore({ client, maximumBytes: 32, now: () => NOW });
    await expect(store.listPage({ cursor: "next", limit: 2 })).resolves.toEqual({
      objectKeys: [KEY],
      nextCursor: "after",
    });
  });
});
