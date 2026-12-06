import { Buffer } from "node:buffer";

import {
  BlobPreconditionFailedError,
  get as blobGet,
  put as blobPut,
} from "@vercel/blob";

import { HelixError, type HelixLocationReceipt } from "./contracts";
import {
  collectBoundedWebStream,
  createLocationReceipt,
  validateObjectPut,
  validateObjectRead,
  verifyObjectBytes,
  type HelixObjectPutRequest,
  type HelixObjectReadRequest,
  type HelixObjectStore,
  type ValidatedHelixObjectPut,
} from "./object-store";

export interface HelixBlobPutOptions {
  readonly access: "private";
  readonly addRandomSuffix: false;
  readonly allowOverwrite: false;
  readonly contentType: string;
  readonly maximumSizeInBytes: number;
}

export interface HelixBlobPutResult {
  readonly pathname: string;
  readonly contentType: string;
  readonly etag: string;
}

export interface HelixBlobGetResult {
  readonly statusCode: 200;
  readonly stream: ReadableStream<Uint8Array>;
  readonly blob: {
    readonly pathname: string;
    readonly contentType: string;
    readonly size: number;
    readonly etag: string;
    readonly uploadedAt: Date;
  };
}

export interface HelixBlobClient {
  put(pathname: string, body: Uint8Array, options: HelixBlobPutOptions): Promise<HelixBlobPutResult>;
  get(
    pathname: string,
    options: { readonly access: "private"; readonly useCache: false },
  ): Promise<HelixBlobGetResult | null>;
}

export interface VercelBlobHelixStoreOptions {
  readonly client?: HelixBlobClient;
  readonly maximumBytes: number;
  readonly now: () => string;
}

const defaultClient: HelixBlobClient = {
  async put(pathname, body, options) {
    return blobPut(pathname, Buffer.from(body), options);
  },
  async get(pathname, options) {
    const result = await blobGet(pathname, options);
    if (!result) return null;
    if (result.statusCode !== 200 || !result.stream || result.blob.contentType == null || result.blob.size == null) {
      throw new HelixError("HOT_CUSTODY_FAILED", "Private Blob returned a non-readable response");
    }
    return {
      statusCode: 200,
      stream: result.stream,
      blob: {
        pathname: result.blob.pathname,
        contentType: result.blob.contentType,
        size: result.blob.size,
        etag: result.blob.etag,
        uploadedAt: result.blob.uploadedAt,
      },
    };
  },
};

function isPreconditionFailure(error: unknown): boolean {
  return error instanceof BlobPreconditionFailedError
    || (error instanceof Error && error.name === "BlobPreconditionFailedError");
}

export class VercelBlobHelixStore implements HelixObjectStore {
  readonly custodian = "hot" as const;
  readonly provider = "vercel-blob" as const;

  private readonly client: HelixBlobClient;
  private readonly maximumBytes: number;
  private readonly now: () => string;

  constructor(options: VercelBlobHelixStoreOptions) {
    this.client = options.client ?? defaultClient;
    this.maximumBytes = options.maximumBytes;
    this.now = options.now;
  }

  async put(request: HelixObjectPutRequest): Promise<HelixLocationReceipt> {
    const validated = validateObjectPut(request, this.maximumBytes);
    let collision = false;
    let result: HelixBlobPutResult | null = null;
    try {
      result = await this.client.put(validated.objectKey, validated.bytes, {
        access: "private",
        addRandomSuffix: false,
        allowOverwrite: false,
        contentType: validated.mediaType,
        maximumSizeInBytes: this.maximumBytes,
      });
    } catch (error) {
      if (isPreconditionFailure(error)) collision = true;
      else if (error instanceof HelixError) throw error;
      else throw new HelixError("HOT_CUSTODY_FAILED", "Private Blob create-once write failed", { cause: error });
    }

    if (result && (
      result.pathname !== validated.objectKey
      || result.contentType !== validated.mediaType
      || result.etag.length === 0
    )) {
      throw new HelixError("HOT_CUSTODY_FAILED", "Private Blob write response drifted from the requested identity");
    }

    try {
      const verified = await this.readVerified(validated, validated.mediaType);
      return createLocationReceipt({
        custodian: this.custodian,
        provider: this.provider,
        objectSha256: validated.objectSha256,
        byteCount: validated.byteCount,
        etag: verified.etag,
        versionId: null,
        verifiedAt: this.now(),
      });
    } catch (error) {
      if (collision) {
        throw new HelixError("OBJECT_CONFLICT", "Existing private Blob failed identity verification", { cause: error });
      }
      throw error;
    }
  }

  async read(request: HelixObjectReadRequest): Promise<Uint8Array> {
    const validated = validateObjectRead(request, this.maximumBytes);
    return (await this.readVerified(validated)).bytes;
  }

  private async readVerified(
    request: HelixObjectReadRequest & { readonly objectKey: string },
    expectedMediaType?: string,
  ): Promise<{ readonly bytes: Uint8Array; readonly etag: string }> {
    let result: HelixBlobGetResult | null;
    try {
      result = await this.client.get(request.objectKey, { access: "private", useCache: false });
    } catch (error) {
      if (error instanceof HelixError) throw error;
      throw new HelixError("HOT_CUSTODY_FAILED", "Private Blob verification read failed", { cause: error });
    }
    if (!result) throw new HelixError("OBJECT_MISSING", "Private Blob object is missing");
    if (result.blob.pathname !== request.objectKey
      || result.blob.size !== request.byteCount
      || result.blob.etag.length === 0
      || (expectedMediaType !== undefined && result.blob.contentType !== expectedMediaType)) {
      throw new HelixError("OBJECT_CORRUPT", "Private Blob metadata does not match the Helix identity");
    }
    const bytes = await collectBoundedWebStream(result.stream, this.maximumBytes);
    return {
      bytes: verifyObjectBytes(bytes, request.objectSha256, request.byteCount, this.maximumBytes),
      etag: result.blob.etag,
    };
  }
}
