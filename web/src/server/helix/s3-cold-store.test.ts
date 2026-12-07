import { createHash } from "node:crypto";

import {
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { describe, expect, it } from "vitest";

import { HelixError, helixObjectKey } from "./contracts";
import {
  S3ColdHelixStore,
  type HelixS3Client,
} from "./s3-cold-store";

const NOW = "2026-12-06T02:30:00.000Z";
const BYTES = new TextEncoder().encode("gift");
const HASH = createHash("sha256").update(BYTES).digest();
const DIGEST = `sha256:${HASH.toString("hex")}`;
const CHECKSUM = HASH.toString("base64");
const KEY = helixObjectKey(DIGEST);
const MEDIA_TYPE = "application/vnd.wrentech.wren-gift";

async function* body(bytes = BYTES): AsyncIterable<Uint8Array> {
  yield bytes;
}

function head(overrides: Record<string, unknown> = {}) {
  return {
    ContentLength: BYTES.byteLength,
    ContentType: MEDIA_TYPE,
    ETag: '"s3-etag"',
    VersionId: "version-1",
    ServerSideEncryption: "AES256",
    ChecksumSHA256: CHECKSUM,
    Metadata: {
      "helix-sha256": DIGEST,
      "helix-byte-count": String(BYTES.byteLength),
    },
    ...overrides,
  };
}

function get(bytes = BYTES, overrides: Record<string, unknown> = {}) {
  return {
    Body: body(bytes),
    ContentLength: bytes.byteLength,
    ContentType: MEDIA_TYPE,
    ETag: '"s3-etag"',
    VersionId: "version-1",
    ServerSideEncryption: "AES256",
    ChecksumSHA256: CHECKSUM,
    Metadata: {
      "helix-sha256": DIGEST,
      "helix-byte-count": String(BYTES.byteLength),
    },
    ...overrides,
  };
}

function request() {
  return {
    bytes: BYTES,
    objectSha256: DIGEST,
    byteCount: BYTES.byteLength,
    mediaType: MEDIA_TYPE,
  } as const;
}

function expectCode(code: HelixError["code"]): (error: unknown) => boolean {
  return (error) => error instanceof HelixError && error.code === code;
}

describe("S3ColdHelixStore", () => {
  it("uses conditional encrypted checksum write, then head and bounded read verification", async () => {
    const commands: unknown[] = [];
    const client: HelixS3Client = {
      async send(command) {
        commands.push(command);
        if (command instanceof PutObjectCommand) {
          return { ETag: '"s3-etag"', VersionId: "version-1", ChecksumSHA256: CHECKSUM };
        }
        if (command instanceof HeadObjectCommand) return head();
        if (command instanceof GetObjectCommand) return get();
        throw new Error("unexpected command");
      },
    };
    const store = new S3ColdHelixStore({
      client,
      bucket: "forge-cold-test",
      maximumBytes: 32,
      serverSideEncryption: "AES256",
      now: () => NOW,
    });
    const location = await store.put(request());
    expect(commands).toHaveLength(3);

    const put = commands[0] as PutObjectCommand;
    expect(put).toBeInstanceOf(PutObjectCommand);
    expect(put.input).toMatchObject({
      Bucket: "forge-cold-test",
      Key: KEY,
      ContentLength: BYTES.byteLength,
      ContentType: MEDIA_TYPE,
      IfNoneMatch: "*",
      ChecksumSHA256: CHECKSUM,
      ServerSideEncryption: "AES256",
      Metadata: {
        "helix-sha256": DIGEST,
        "helix-byte-count": String(BYTES.byteLength),
      },
    });
    expect(Array.from(put.input.Body as Uint8Array)).toEqual(Array.from(BYTES));
    expect((commands[1] as HeadObjectCommand).input).toEqual({
      Bucket: "forge-cold-test",
      Key: KEY,
      ChecksumMode: "ENABLED",
    });
    expect((commands[2] as GetObjectCommand).input).toEqual({
      Bucket: "forge-cold-test",
      Key: KEY,
      ChecksumMode: "ENABLED",
    });
    expect(location).toMatchObject({
      custodian: "cold",
      provider: "s3-compatible",
      object_key: KEY,
      payload_sha256: DIGEST,
      etag: '"s3-etag"',
      version_id: "version-1",
    });
  });

  it("accepts a conditional-write conflict only after complete existing-object verification", async () => {
    const client: HelixS3Client = {
      async send(command) {
        if (command instanceof PutObjectCommand) {
          throw Object.assign(new Error("precondition"), { $metadata: { httpStatusCode: 412 } });
        }
        if (command instanceof HeadObjectCommand) return head();
        if (command instanceof GetObjectCommand) return get();
        throw new Error("unexpected command");
      },
    };
    await expect(new S3ColdHelixStore({
      client,
      bucket: "forge-cold-test",
      maximumBytes: 32,
      serverSideEncryption: "AES256",
      now: () => NOW,
    }).put(request())).resolves.toMatchObject({ payload_sha256: DIGEST });

    const corrupt: HelixS3Client = {
      ...client,
      async send(command) {
        if (command instanceof PutObjectCommand) {
          throw Object.assign(new Error("precondition"), { $metadata: { httpStatusCode: 412 } });
        }
        if (command instanceof HeadObjectCommand) return head();
        if (command instanceof GetObjectCommand) {
          return get(new TextEncoder().encode("evil"), { ChecksumSHA256: undefined });
        }
        throw new Error("unexpected command");
      },
    };
    await expect(new S3ColdHelixStore({
      client: corrupt,
      bucket: "forge-cold-test",
      maximumBytes: 32,
      serverSideEncryption: "AES256",
      now: () => NOW,
    }).put(request())).rejects.toSatisfy(expectCode("OBJECT_CONFLICT"));
  });

  it("rejects missing versioning, checksum, metadata, and encryption evidence", async () => {
    for (const [drift, missingField] of [
      [{ VersionId: undefined }, "VersionId"],
      [{ ChecksumSHA256: undefined }, "ChecksumSHA256"],
      [{ ServerSideEncryption: undefined }, "ServerSideEncryption"],
      [{ Metadata: {} }, "Metadata.helix-sha256"],
    ] as const) {
      const client: HelixS3Client = {
        async send(command) {
          if (command instanceof PutObjectCommand) return {};
          if (command instanceof HeadObjectCommand) return head(drift);
          if (command instanceof GetObjectCommand) return get();
          throw new Error("unexpected command");
        },
      };
      await expect(new S3ColdHelixStore({
        client,
        bucket: "forge-cold-test",
        maximumBytes: 32,
        serverSideEncryption: "AES256",
        now: () => NOW,
      }).put(request())).rejects.toSatisfy((error: unknown) => (
        error instanceof HelixError
        && error.code === "OBJECT_CORRUPT"
        && error.message.includes(missingField)
      ));
    }
  });

  it("maps missing reads and bounded stream overflow without releasing bytes", async () => {
    const missing: HelixS3Client = {
      async send(command) {
        if (command instanceof HeadObjectCommand) {
          throw Object.assign(new Error("missing"), { $metadata: { httpStatusCode: 404 } });
        }
        throw new Error("unexpected command");
      },
    };
    await expect(new S3ColdHelixStore({
      client: missing,
      bucket: "forge-cold-test",
      maximumBytes: 4,
      serverSideEncryption: "AES256",
      now: () => NOW,
    }).read({ objectSha256: DIGEST, byteCount: BYTES.byteLength }))
      .rejects.toSatisfy(expectCode("OBJECT_MISSING"));

    const oversized: HelixS3Client = {
      async send(command) {
        if (command instanceof HeadObjectCommand) return head();
        if (command instanceof GetObjectCommand) {
          return get(new TextEncoder().encode("12345"), {
            ContentLength: BYTES.byteLength,
            ChecksumSHA256: undefined,
          });
        }
        throw new Error("unexpected command");
      },
    };
    await expect(new S3ColdHelixStore({
      client: oversized,
      bucket: "forge-cold-test",
      maximumBytes: 4,
      serverSideEncryption: "AES256",
      now: () => NOW,
    }).read({ objectSha256: DIGEST, byteCount: BYTES.byteLength }))
      .rejects.toSatisfy(expectCode("OBJECT_TOO_LARGE"));
  });

  it("lists only canonical Helix keys with the provider continuation token", async () => {
    const client: HelixS3Client = {
      async send(command) {
        expect(command).toBeInstanceOf(ListObjectsV2Command);
        expect((command as ListObjectsV2Command).input).toEqual({
          Bucket: "forge-cold-test",
          Prefix: "helix/v1/sha256/",
          MaxKeys: 2,
          ContinuationToken: "next",
        });
        return { Contents: [{ Key: KEY }], IsTruncated: true, NextContinuationToken: "after" };
      },
    };
    const store = new S3ColdHelixStore({
      client,
      bucket: "forge-cold-test",
      maximumBytes: 32,
      serverSideEncryption: "AES256",
      now: () => NOW,
    });
    await expect(store.listPage({ cursor: "next", limit: 2 })).resolves.toEqual({
      objectKeys: [KEY],
      nextCursor: "after",
    });
  });
});
