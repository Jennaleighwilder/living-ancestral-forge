import { createHash } from "node:crypto";

import { HelixError, HelixObjectKeySchema, type HelixLocationReceipt } from "./contracts";
import {
  createLocationReceipt,
  validateObjectPut,
  validateObjectRead,
  verifyObjectBytes,
  type HelixObjectPutRequest,
  type HelixObjectReadRequest,
  type HelixObjectCatalog,
  type HelixObjectCatalogPage,
  type HelixObjectCatalogRequest,
} from "./object-store";

interface StoredMemoryObject {
  bytes: Uint8Array;
  contentType: string;
  etag: string;
  versionId: string | null;
  verifiedAt: string;
}

export interface MemoryHelixObjectStoreHarness {
  seedRaw(
    objectKey: string,
    bytes: Uint8Array,
    metadata: { readonly contentType: string; readonly etag: string; readonly versionId?: string | null },
  ): void;
  tamper(objectKey: string, bytes: Uint8Array): void;
  remove(objectKey: string): void;
  readonly size: number;
}

export interface MemoryHelixObjectStoreOptions {
  readonly custodian: HelixLocationReceipt["custodian"];
  readonly provider: HelixLocationReceipt["provider"];
  readonly maximumBytes: number;
  readonly now: () => string;
}

export class MemoryHelixObjectStore implements HelixObjectCatalog {
  readonly custodian: HelixLocationReceipt["custodian"];
  readonly provider: HelixLocationReceipt["provider"];
  readonly harness: MemoryHelixObjectStoreHarness;

  private readonly objects = new Map<string, StoredMemoryObject>();
  private readonly maximumBytes: number;
  private readonly now: () => string;

  constructor(options: MemoryHelixObjectStoreOptions) {
    this.custodian = options.custodian;
    this.provider = options.provider;
    this.maximumBytes = options.maximumBytes;
    this.now = options.now;
    const owner = this;
    this.harness = {
      seedRaw(objectKey, bytes, metadata) {
        owner.objects.set(objectKey, {
          bytes: new Uint8Array(bytes),
          contentType: metadata.contentType,
          etag: metadata.etag,
          versionId: metadata.versionId ?? null,
          verifiedAt: owner.now(),
        });
      },
      tamper(objectKey, bytes) {
        const current = owner.objects.get(objectKey);
        if (!current) throw new Error("Cannot tamper with a missing memory object");
        owner.objects.set(objectKey, { ...current, bytes: new Uint8Array(bytes) });
      },
      remove(objectKey) {
        owner.objects.delete(objectKey);
      },
      get size() {
        return owner.objects.size;
      },
    };
  }

  async put(request: HelixObjectPutRequest): Promise<HelixLocationReceipt> {
    const validated = validateObjectPut(request, this.maximumBytes);
    const existing = this.objects.get(validated.objectKey);
    if (existing) {
      try {
        verifyObjectBytes(
          existing.bytes,
          validated.objectSha256,
          validated.byteCount,
          this.maximumBytes,
        );
      } catch {
        throw new HelixError("OBJECT_CONFLICT", "Digest key is occupied by conflicting bytes");
      }
      if (existing.contentType !== validated.mediaType) {
        throw new HelixError("OBJECT_CONFLICT", "Digest key is occupied by conflicting metadata");
      }
      return this.location(validated.objectSha256, validated.byteCount, existing);
    }

    const verifiedAt = this.now();
    const hex = createHash("sha256").update(validated.bytes).digest("hex");
    const stored: StoredMemoryObject = {
      bytes: new Uint8Array(validated.bytes),
      contentType: validated.mediaType,
      etag: `"${hex}"`,
      versionId: this.custodian === "cold" ? `memory-${hex}` : null,
      verifiedAt,
    };
    this.objects.set(validated.objectKey, stored);
    return this.location(validated.objectSha256, validated.byteCount, stored);
  }

  async read(request: HelixObjectReadRequest): Promise<Uint8Array> {
    const validated = validateObjectRead(request, this.maximumBytes);
    const stored = this.objects.get(validated.objectKey);
    if (!stored) throw new HelixError("OBJECT_MISSING", "Object is absent from this custodian");
    return verifyObjectBytes(
      stored.bytes,
      validated.objectSha256,
      validated.byteCount,
      this.maximumBytes,
    );
  }

  async listPage(request: HelixObjectCatalogRequest): Promise<HelixObjectCatalogPage> {
    if (!Number.isSafeInteger(request.limit) || request.limit < 1 || request.limit > 1_000) {
      throw new HelixError("CONFIGURATION_MISSING", "Object catalog page limit must be between 1 and 1000");
    }
    const offset = request.cursor === null ? 0 : Number(request.cursor);
    if (!Number.isSafeInteger(offset) || offset < 0) {
      throw new HelixError("CONFIGURATION_MISSING", "Object catalog cursor is invalid");
    }
    const sorted = [...this.objects.keys()].sort().map((key) => HelixObjectKeySchema.parse(key));
    const objectKeys = sorted.slice(offset, offset + request.limit);
    const next = offset + objectKeys.length;
    return { objectKeys, nextCursor: next < sorted.length ? String(next) : null };
  }

  private location(
    objectSha256: string,
    byteCount: number,
    stored: StoredMemoryObject,
  ): HelixLocationReceipt {
    return createLocationReceipt({
      custodian: this.custodian,
      provider: this.provider,
      objectSha256,
      byteCount,
      etag: stored.etag,
      versionId: stored.versionId,
      verifiedAt: stored.verifiedAt,
    });
  }
}
