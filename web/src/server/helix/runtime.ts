import type { S3ClientConfig, ServerSideEncryption } from "@aws-sdk/client-s3";

import { HelixError } from "./contracts";
import type { HelixIdentityCatalog } from "./identity-store";
import { NeonHelixIdentityStore } from "./neon-identity-store";
import type { HelixObjectCatalog } from "./object-store";
import { S3ColdHelixStore } from "./s3-cold-store";
import { ForgeHelixVault } from "./vault";
import { VercelBlobHelixStore } from "./vercel-blob-store";

const MAX_CONFIGURED_OBJECT_BYTES = 1_073_741_824;

export interface HelixRuntimeAuthority extends HelixIdentityCatalog {
  readonly durability: "durable" | "memory";
  migrate(): Promise<void>;
}

interface HelixHotRuntimeOptions {
  readonly blobStoreId: string;
  readonly maximumBytes: number;
  readonly now: () => string;
}

interface HelixColdRuntimeOptions {
  readonly bucket: string;
  readonly clientConfig: S3ClientConfig;
  readonly maximumBytes: number;
  readonly serverSideEncryption: Extract<ServerSideEncryption, "AES256" | "aws:kms">;
  readonly sseKmsKeyId?: string;
  readonly now: () => string;
}

export interface HelixRuntimeFactories {
  createAuthority(connectionString: string): HelixRuntimeAuthority;
  createHot(options: HelixHotRuntimeOptions): HelixObjectCatalog;
  createCold(options: HelixColdRuntimeOptions): HelixObjectCatalog;
  readonly now: () => string;
}

interface HelixRuntimeConfig {
  readonly databaseUrl: string;
  readonly blobStoreId: string;
  readonly coldBucket: string;
  readonly coldClientConfig: S3ClientConfig;
  readonly serverSideEncryption: Extract<ServerSideEncryption, "AES256" | "aws:kms">;
  readonly sseKmsKeyId?: string;
  readonly maximumBytes: number;
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new HelixError("CONFIGURATION_MISSING", `${name} is required for Helix custody`);
  return value;
}

function parseConfiguration(env: NodeJS.ProcessEnv): HelixRuntimeConfig {
  if (env.HELIX_CUSTODY_REQUIRED !== "1") {
    throw new HelixError(
      "CONFIGURATION_MISSING",
      "HELIX_CUSTODY_REQUIRED must be exactly 1 before final gifts can be released",
    );
  }
  const databaseUrl = required(env, "DATABASE_URL");
  const databaseProtocol = new URL(databaseUrl).protocol;
  if (databaseProtocol !== "postgres:" && databaseProtocol !== "postgresql:") {
    throw new HelixError("CONFIGURATION_MISSING", "DATABASE_URL must use PostgreSQL");
  }
  const blobStoreId = required(env, "BLOB_STORE_ID");
  if (!env.VERCEL_OIDC_TOKEN?.trim() && !env.BLOB_READ_WRITE_TOKEN?.trim()) {
    throw new HelixError(
      "CONFIGURATION_MISSING",
      "Blob authentication requires VERCEL_OIDC_TOKEN or BLOB_READ_WRITE_TOKEN",
    );
  }

  const coldBucket = required(env, "HELIX_COLD_S3_BUCKET");
  const region = required(env, "HELIX_COLD_S3_REGION");
  const accessKeyId = required(env, "HELIX_COLD_S3_ACCESS_KEY_ID");
  const secretAccessKey = required(env, "HELIX_COLD_S3_SECRET_ACCESS_KEY");
  const rawMaximum = required(env, "HELIX_MAX_OBJECT_BYTES");
  if (!/^[1-9][0-9]*$/u.test(rawMaximum)) {
    throw new HelixError("CONFIGURATION_MISSING", "HELIX_MAX_OBJECT_BYTES must be a bounded positive integer");
  }
  const maximumBytes = Number(rawMaximum);
  if (!Number.isSafeInteger(maximumBytes) || maximumBytes > MAX_CONFIGURED_OBJECT_BYTES) {
    throw new HelixError(
      "CONFIGURATION_MISSING",
      `HELIX_MAX_OBJECT_BYTES must not exceed ${MAX_CONFIGURED_OBJECT_BYTES}`,
    );
  }

  const rawEncryption = env.HELIX_COLD_S3_SSE?.trim() || "AES256";
  if (rawEncryption !== "AES256" && rawEncryption !== "aws:kms") {
    throw new HelixError("CONFIGURATION_MISSING", "HELIX_COLD_S3_SSE must be AES256 or aws:kms");
  }
  const sseKmsKeyId = env.HELIX_COLD_S3_KMS_KEY_ID?.trim() || undefined;
  if (rawEncryption === "aws:kms" && !sseKmsKeyId) {
    throw new HelixError("CONFIGURATION_MISSING", "HELIX_COLD_S3_KMS_KEY_ID is required for aws:kms");
  }

  const endpoint = env.HELIX_COLD_S3_ENDPOINT?.trim();
  if (endpoint && new URL(endpoint).protocol !== "https:") {
    throw new HelixError("CONFIGURATION_MISSING", "HELIX_COLD_S3_ENDPOINT must use HTTPS");
  }
  return {
    databaseUrl,
    blobStoreId,
    coldBucket,
    maximumBytes,
    serverSideEncryption: rawEncryption,
    ...(sseKmsKeyId ? { sseKmsKeyId } : {}),
    coldClientConfig: {
      region,
      ...(endpoint ? { endpoint } : {}),
      credentials: {
        accessKeyId,
        secretAccessKey,
        ...(env.HELIX_COLD_S3_SESSION_TOKEN?.trim()
          ? { sessionToken: env.HELIX_COLD_S3_SESSION_TOKEN.trim() }
          : {}),
      },
    },
  };
}

const productionFactories: HelixRuntimeFactories = {
  createAuthority: (connectionString) => NeonHelixIdentityStore.fromConnectionString(connectionString),
  createHot: ({ maximumBytes, now }) => new VercelBlobHelixStore({ maximumBytes, now }),
  createCold: (options) => S3ColdHelixStore.fromClientConfig(options),
  now: () => new Date().toISOString(),
};

export async function initializeHelixVaultFromEnvironment(
  env: NodeJS.ProcessEnv,
  factories: HelixRuntimeFactories = productionFactories,
): Promise<ForgeHelixVault> {
  return (await initializeHelixRuntimeComponents(env, factories)).vault;
}

export interface HelixRuntimeComponents {
  readonly authority: HelixRuntimeAuthority;
  readonly hot: HelixObjectCatalog;
  readonly cold: HelixObjectCatalog;
  readonly vault: ForgeHelixVault;
  readonly maximumBytes: number;
}

export async function initializeHelixRuntimeComponents(
  env: NodeJS.ProcessEnv,
  factories: HelixRuntimeFactories = productionFactories,
): Promise<HelixRuntimeComponents> {
  const config = parseConfiguration(env);
  const authority = factories.createAuthority(config.databaseUrl);
  if (authority.durability !== "durable") {
    throw new HelixError("CONFIGURATION_MISSING", "Production Helix requires a durable authority");
  }
  await authority.migrate();
  const hot = factories.createHot({
    blobStoreId: config.blobStoreId,
    maximumBytes: config.maximumBytes,
    now: factories.now,
  });
  const cold = factories.createCold({
    bucket: config.coldBucket,
    clientConfig: config.coldClientConfig,
    maximumBytes: config.maximumBytes,
    serverSideEncryption: config.serverSideEncryption,
    ...(config.sseKmsKeyId ? { sseKmsKeyId: config.sseKmsKeyId } : {}),
    now: factories.now,
  });
  const vault = new ForgeHelixVault({
    authority,
    hot,
    cold,
    maximumBytes: config.maximumBytes,
    now: factories.now,
  });
  return { authority, hot, cold, vault, maximumBytes: config.maximumBytes };
}

let productionVault: Promise<ForgeHelixVault> | null = null;

export function getProductionHelixVault(): Promise<ForgeHelixVault> {
  productionVault ??= initializeHelixVaultFromEnvironment(process.env).catch((error) => {
    productionVault = null;
    throw error;
  });
  return productionVault;
}
