import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";

import {
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  type GetObjectCommandOutput,
  type HeadObjectCommandOutput,
  type S3ClientConfig,
  type ServerSideEncryption,
  type ListObjectsV2CommandOutput,
} from "@aws-sdk/client-s3";

import { HelixError, HelixObjectKeySchema, type HelixLocationReceipt } from "./contracts";
import {
  collectBoundedAsyncIterable,
  collectBoundedWebStream,
  createLocationReceipt,
  validateObjectPut,
  validateObjectRead,
  verifyObjectBytes,
  type HelixObjectPutRequest,
  type HelixObjectReadRequest,
  type HelixObjectCatalog,
  type HelixObjectCatalogPage,
  type HelixObjectCatalogRequest,
  type ValidatedHelixObjectPut,
} from "./object-store";

export type HelixS3Command = PutObjectCommand | HeadObjectCommand | GetObjectCommand | ListObjectsV2Command;

export interface HelixS3Client {
  send(command: HelixS3Command): Promise<unknown>;
}

export interface S3ColdHelixStoreOptions {
  readonly client: HelixS3Client;
  readonly bucket: string;
  readonly maximumBytes: number;
  readonly serverSideEncryption: Extract<ServerSideEncryption, "AES256" | "aws:kms">;
  readonly sseKmsKeyId?: string;
  readonly now: () => string;
}

interface VerifiedColdObject {
  readonly bytes: Uint8Array;
  readonly etag: string;
  readonly versionId: string;
}

function providerStatus(error: unknown): number | undefined {
  if (!error || typeof error !== "object") return undefined;
  const metadata = Reflect.get(error, "$metadata");
  if (!metadata || typeof metadata !== "object") return undefined;
  const status = Reflect.get(metadata, "httpStatusCode");
  return typeof status === "number" ? status : undefined;
}

function isPreconditionFailure(error: unknown): boolean {
  return providerStatus(error) === 412
    || (error instanceof Error && ["PreconditionFailed", "ConditionalRequestConflict"].includes(error.name));
}

function isMissing(error: unknown): boolean {
  return providerStatus(error) === 404
    || (error instanceof Error && ["NoSuchKey", "NotFound"].includes(error.name));
}

function checksumSha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("base64");
}

function metadataMatches(
  output: HeadObjectCommandOutput | GetObjectCommandOutput,
  request: HelixObjectReadRequest,
  checksum: string,
  expectedEncryption: string,
  expectedMediaType?: string,
  expectedKmsKeyId?: string,
): output is (HeadObjectCommandOutput | GetObjectCommandOutput) & {
  ETag: string;
  VersionId: string;
} {
  return metadataMismatchFields(
    output,
    request,
    checksum,
    expectedEncryption,
    expectedMediaType,
    expectedKmsKeyId,
  ).length === 0;
}

function metadataMismatchFields(
  output: HeadObjectCommandOutput | GetObjectCommandOutput,
  request: HelixObjectReadRequest,
  checksum: string,
  expectedEncryption: string,
  expectedMediaType?: string,
  expectedKmsKeyId?: string,
): string[] {
  const fields: string[] = [];
  if (output.ContentLength !== request.byteCount) fields.push("ContentLength");
  if (typeof output.ContentType !== "string"
    || output.ContentType.length === 0
    || (expectedMediaType !== undefined && output.ContentType !== expectedMediaType)) {
    fields.push("ContentType");
  }
  if (typeof output.ETag !== "string" || output.ETag.length === 0) fields.push("ETag");
  if (typeof output.VersionId !== "string" || output.VersionId.length === 0) fields.push("VersionId");
  if (output.ServerSideEncryption !== expectedEncryption) fields.push("ServerSideEncryption");
  if (expectedKmsKeyId !== undefined && output.SSEKMSKeyId !== expectedKmsKeyId) fields.push("SSEKMSKeyId");
  if (output.ChecksumSHA256 !== checksum) fields.push("ChecksumSHA256");
  if (output.Metadata?.["helix-sha256"] !== request.objectSha256) fields.push("Metadata.helix-sha256");
  if (output.Metadata?.["helix-byte-count"] !== String(request.byteCount)) {
    fields.push("Metadata.helix-byte-count");
  }
  return fields;
}

async function boundedS3Body(body: unknown, maximumBytes: number): Promise<Uint8Array> {
  if (body && typeof body === "object" && Symbol.asyncIterator in body) {
    return collectBoundedAsyncIterable(body as AsyncIterable<Uint8Array>, maximumBytes);
  }
  if (body && typeof body === "object" && "transformToWebStream" in body) {
    const transform = Reflect.get(body, "transformToWebStream");
    if (typeof transform === "function") {
      return collectBoundedWebStream(
        transform.call(body) as ReadableStream<Uint8Array>,
        maximumBytes,
      );
    }
  }
  throw new HelixError("COLD_CUSTODY_FAILED", "Cold provider did not return a bounded-readable body");
}

export class S3ColdHelixStore implements HelixObjectCatalog {
  readonly custodian = "cold" as const;
  readonly provider = "s3-compatible" as const;

  private readonly client: HelixS3Client;
  private readonly bucket: string;
  private readonly maximumBytes: number;
  private readonly serverSideEncryption: Extract<ServerSideEncryption, "AES256" | "aws:kms">;
  private readonly sseKmsKeyId?: string;
  private readonly now: () => string;

  constructor(options: S3ColdHelixStoreOptions) {
    if (options.bucket.trim().length === 0) {
      throw new HelixError("CONFIGURATION_MISSING", "Cold bucket name is required");
    }
    if (options.serverSideEncryption === "aws:kms" && !options.sseKmsKeyId) {
      throw new HelixError("CONFIGURATION_MISSING", "KMS encryption requires sseKmsKeyId");
    }
    this.client = options.client;
    this.bucket = options.bucket;
    this.maximumBytes = options.maximumBytes;
    this.serverSideEncryption = options.serverSideEncryption;
    this.sseKmsKeyId = options.sseKmsKeyId;
    this.now = options.now;
  }

  static fromClientConfig(
    options: Omit<S3ColdHelixStoreOptions, "client"> & { readonly clientConfig: S3ClientConfig },
  ): S3ColdHelixStore {
    const client = new S3Client(options.clientConfig);
    return new S3ColdHelixStore({ ...options, client });
  }

  async put(request: HelixObjectPutRequest): Promise<HelixLocationReceipt> {
    const validated = validateObjectPut(request, this.maximumBytes);
    const checksum = checksumSha256(validated.bytes);
    let collision = false;
    try {
      await this.client.send(new PutObjectCommand({
        Bucket: this.bucket,
        Key: validated.objectKey,
        Body: Buffer.from(validated.bytes),
        ContentLength: validated.byteCount,
        ContentType: validated.mediaType,
        IfNoneMatch: "*",
        ChecksumSHA256: checksum,
        ServerSideEncryption: this.serverSideEncryption,
        ...(this.sseKmsKeyId ? { SSEKMSKeyId: this.sseKmsKeyId } : {}),
        Metadata: {
          "helix-sha256": validated.objectSha256,
          "helix-byte-count": String(validated.byteCount),
        },
      }));
    } catch (error) {
      if (isPreconditionFailure(error)) collision = true;
      else throw new HelixError("COLD_CUSTODY_FAILED", "Cold create-once write failed", { cause: error });
    }

    try {
      const verified = await this.readVerified(validated, validated.mediaType);
      return createLocationReceipt({
        custodian: this.custodian,
        provider: this.provider,
        objectSha256: validated.objectSha256,
        byteCount: validated.byteCount,
        etag: verified.etag,
        versionId: verified.versionId,
        verifiedAt: this.now(),
      });
    } catch (error) {
      if (collision) {
        throw new HelixError("OBJECT_CONFLICT", "Existing cold object failed complete identity verification", { cause: error });
      }
      throw error;
    }
  }

  async read(request: HelixObjectReadRequest): Promise<Uint8Array> {
    const validated = validateObjectRead(request, this.maximumBytes);
    return (await this.readVerified(validated)).bytes;
  }

  async listPage(request: HelixObjectCatalogRequest): Promise<HelixObjectCatalogPage> {
    if (!Number.isSafeInteger(request.limit) || request.limit < 1 || request.limit > 1_000) {
      throw new HelixError("CONFIGURATION_MISSING", "Cold catalog limit must be between 1 and 1000");
    }
    let result: ListObjectsV2CommandOutput;
    try {
      result = await this.client.send(new ListObjectsV2Command({
        Bucket: this.bucket,
        Prefix: "helix/v1/sha256/",
        MaxKeys: request.limit,
        ...(request.cursor ? { ContinuationToken: request.cursor } : {}),
      })) as ListObjectsV2CommandOutput;
    } catch (error) {
      throw new HelixError("COLD_CUSTODY_FAILED", "Cold object catalog failed", { cause: error });
    }
    const objectKeys = (result.Contents ?? []).map((entry) => HelixObjectKeySchema.parse(entry.Key));
    if (result.IsTruncated && !result.NextContinuationToken) {
      throw new HelixError("COLD_CUSTODY_FAILED", "Cold catalog omitted its continuation token");
    }
    return {
      objectKeys,
      nextCursor: result.IsTruncated ? result.NextContinuationToken ?? null : null,
    };
  }

  private async readVerified(
    request: HelixObjectReadRequest & { readonly objectKey: string },
    expectedMediaType?: string,
  ): Promise<VerifiedColdObject> {
    const checksum = Buffer.from(request.objectSha256.slice("sha256:".length), "hex").toString("base64");
    let head: HeadObjectCommandOutput;
    try {
      head = await this.client.send(new HeadObjectCommand({
        Bucket: this.bucket,
        Key: request.objectKey,
        ChecksumMode: "ENABLED",
      })) as HeadObjectCommandOutput;
    } catch (error) {
      if (isMissing(error)) throw new HelixError("OBJECT_MISSING", "Cold object is missing", { cause: error });
      throw new HelixError("COLD_CUSTODY_FAILED", "Cold metadata verification failed", { cause: error });
    }
    const headMismatches = metadataMismatchFields(
      head,
      request,
      checksum,
      this.serverSideEncryption,
      expectedMediaType,
      this.sseKmsKeyId,
    );
    if (headMismatches.length > 0) {
      throw new HelixError("OBJECT_CORRUPT", `Cold metadata mismatch: ${headMismatches.join(", ")}`);
    }

    let object: GetObjectCommandOutput;
    try {
      object = await this.client.send(new GetObjectCommand({
        Bucket: this.bucket,
        Key: request.objectKey,
        ChecksumMode: "ENABLED",
      })) as GetObjectCommandOutput;
    } catch (error) {
      if (isMissing(error)) throw new HelixError("OBJECT_MISSING", "Cold object vanished during verification", { cause: error });
      throw new HelixError("COLD_CUSTODY_FAILED", "Cold content verification failed", { cause: error });
    }
    const bytes = await boundedS3Body(object.Body, this.maximumBytes);
    if (!metadataMatches(
      object,
      request,
      checksum,
      this.serverSideEncryption,
      expectedMediaType,
      this.sseKmsKeyId,
    ) || object.ETag !== head.ETag || object.VersionId !== head.VersionId) {
      throw new HelixError("OBJECT_CORRUPT", "Cold read metadata changed during verification");
    }
    return {
      bytes: verifyObjectBytes(bytes, request.objectSha256, request.byteCount, this.maximumBytes),
      etag: head.ETag,
      versionId: head.VersionId,
    };
  }
}
