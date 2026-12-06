import { createHash } from "node:crypto";

import {
  HelixByteCountSchema,
  HelixDigestSchema,
  HelixError,
  HelixLocationReceiptSchema,
  HelixMediaTypeSchema,
  helixObjectKey,
  type HelixLocationReceipt,
} from "./contracts";

export interface HelixObjectPutRequest {
  readonly bytes: Uint8Array;
  readonly objectSha256: string;
  readonly byteCount: number;
  readonly mediaType: string;
}

export interface HelixObjectReadRequest {
  readonly objectSha256: string;
  readonly byteCount: number;
}

export interface HelixObjectStore {
  readonly custodian: HelixLocationReceipt["custodian"];
  readonly provider: HelixLocationReceipt["provider"];
  put(request: HelixObjectPutRequest): Promise<HelixLocationReceipt>;
  read(request: HelixObjectReadRequest): Promise<Uint8Array>;
}

export interface HelixObjectCatalogRequest {
  readonly cursor: string | null;
  readonly limit: number;
}

export interface HelixObjectCatalogPage {
  readonly objectKeys: readonly string[];
  readonly nextCursor: string | null;
}

export interface HelixObjectCatalog extends HelixObjectStore {
  listPage(request: HelixObjectCatalogRequest): Promise<HelixObjectCatalogPage>;
}

export interface ValidatedHelixObjectPut {
  readonly bytes: Uint8Array;
  readonly objectSha256: string;
  readonly byteCount: number;
  readonly mediaType: string;
  readonly objectKey: string;
}

export interface HelixLocationInput {
  readonly custodian: HelixLocationReceipt["custodian"];
  readonly provider: HelixLocationReceipt["provider"];
  readonly objectSha256: string;
  readonly byteCount: number;
  readonly etag: string;
  readonly versionId: string | null;
  readonly verifiedAt: string;
}

export function sha256Digest(bytes: Uint8Array): string {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

export function validateObjectPut(
  request: HelixObjectPutRequest,
  maximumBytes: number,
): ValidatedHelixObjectPut {
  const digest = HelixDigestSchema.safeParse(request.objectSha256);
  if (!digest.success) {
    throw new HelixError("INVALID_DIGEST", "Object digest is not a canonical SHA-256 digest");
  }
  const byteCount = HelixByteCountSchema.safeParse(request.byteCount);
  const mediaType = HelixMediaTypeSchema.safeParse(request.mediaType);
  if (!byteCount.success || !mediaType.success || request.byteCount !== request.bytes.byteLength) {
    throw new HelixError("INVALID_METADATA", "Object metadata does not match the supplied bytes");
  }
  if (!Number.isSafeInteger(maximumBytes) || maximumBytes < 0) {
    throw new HelixError("CONFIGURATION_MISSING", "Object-store maximumBytes must be a safe non-negative integer");
  }
  if (request.byteCount > maximumBytes) {
    throw new HelixError("OBJECT_TOO_LARGE", "Object exceeds the configured storage boundary");
  }
  if (sha256Digest(request.bytes) !== digest.data) {
    throw new HelixError("INVALID_DIGEST", "Object bytes do not match objectSha256");
  }
  return {
    bytes: new Uint8Array(request.bytes),
    objectSha256: digest.data,
    byteCount: byteCount.data,
    mediaType: mediaType.data,
    objectKey: helixObjectKey(digest.data),
  };
}

export function validateObjectRead(
  request: HelixObjectReadRequest,
  maximumBytes: number,
): HelixObjectReadRequest & { readonly objectKey: string } {
  const digest = HelixDigestSchema.safeParse(request.objectSha256);
  const byteCount = HelixByteCountSchema.safeParse(request.byteCount);
  if (!digest.success) {
    throw new HelixError("INVALID_DIGEST", "Object digest is not a canonical SHA-256 digest");
  }
  if (!byteCount.success) {
    throw new HelixError("INVALID_METADATA", "Object byte count is invalid");
  }
  if (request.byteCount > maximumBytes) {
    throw new HelixError("OBJECT_TOO_LARGE", "Object exceeds the configured read boundary");
  }
  return {
    objectSha256: digest.data,
    byteCount: byteCount.data,
    objectKey: helixObjectKey(digest.data),
  };
}

export function verifyObjectBytes(
  bytes: Uint8Array,
  expectedDigest: string,
  expectedByteCount: number,
  maximumBytes: number,
): Uint8Array {
  if (bytes.byteLength > maximumBytes) {
    throw new HelixError("OBJECT_TOO_LARGE", "Provider returned more bytes than the configured boundary");
  }
  if (bytes.byteLength !== expectedByteCount || sha256Digest(bytes) !== expectedDigest) {
    throw new HelixError("OBJECT_CORRUPT", "Provider bytes do not match the Helix identity");
  }
  return new Uint8Array(bytes);
}

export async function collectBoundedWebStream(
  stream: ReadableStream<Uint8Array>,
  maximumBytes: number,
): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      total += result.value.byteLength;
      if (total > maximumBytes) {
        await reader.cancel("Helix bounded read exceeded");
        throw new HelixError("OBJECT_TOO_LARGE", "Provider stream exceeded the configured boundary");
      }
      chunks.push(new Uint8Array(result.value));
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export async function collectBoundedAsyncIterable(
  body: AsyncIterable<Uint8Array>,
  maximumBytes: number,
): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let total = 0;
  for await (const chunk of body) {
    const bytes = new Uint8Array(chunk);
    total += bytes.byteLength;
    if (total > maximumBytes) {
      throw new HelixError("OBJECT_TOO_LARGE", "Provider stream exceeded the configured boundary");
    }
    chunks.push(bytes);
  }
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

export function createLocationReceipt(input: HelixLocationInput): HelixLocationReceipt {
  return HelixLocationReceiptSchema.parse({
    schema: "helix.location/v1",
    custodian: input.custodian,
    provider: input.provider,
    object_key: helixObjectKey(input.objectSha256),
    payload_sha256: input.objectSha256,
    byte_count: input.byteCount,
    etag: input.etag,
    version_id: input.versionId,
    verified_at: input.verifiedAt,
  });
}
