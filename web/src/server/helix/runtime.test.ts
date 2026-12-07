// @vitest-environment node

import { describe, expect, it, vi } from "vitest";

import { MemoryHelixIdentityStore } from "./memory-identity-store";
import { MemoryHelixObjectStore } from "./memory-object-store";
import {
  initializeHelixVaultFromEnvironment,
  type HelixRuntimeFactories,
} from "./runtime";

const COMPLETE_ENV: NodeJS.ProcessEnv = {
  NODE_ENV: "test",
  DATABASE_URL: "postgresql://helix.example.invalid/forge",
  BLOB_STORE_ID: "store_helix_hot",
  VERCEL_OIDC_TOKEN: "test-oidc-token",
  HELIX_COLD_S3_BUCKET: "forge-helix-cold",
  HELIX_COLD_S3_REGION: "us-east-1",
  HELIX_COLD_S3_ACCESS_KEY_ID: "test-access-key",
  HELIX_COLD_S3_SECRET_ACCESS_KEY: "test-secret-key",
  HELIX_COLD_S3_SSE: "AES256",
  HELIX_MAX_OBJECT_BYTES: "268435456",
  HELIX_CUSTODY_REQUIRED: "1",
};

function durableFactories(): HelixRuntimeFactories {
  const authority = Object.assign(new MemoryHelixIdentityStore(), {
    durability: "durable" as const,
    migrate: vi.fn(async () => undefined),
  });
  return {
    createAuthority: vi.fn(() => authority),
    createHot: vi.fn(({ maximumBytes, now }) => new MemoryHelixObjectStore({
      custodian: "hot",
      provider: "vercel-blob",
      maximumBytes,
      now,
    })),
    createCold: vi.fn(({ maximumBytes, now }) => new MemoryHelixObjectStore({
      custodian: "cold",
      provider: "s3-compatible",
      maximumBytes,
      now,
    })),
    now: () => "2026-12-06T06:00:00.000Z",
  };
}

describe("production Helix runtime", () => {
  it.each([
    ["DATABASE_URL", /DATABASE_URL/u],
    ["BLOB_STORE_ID", /BLOB_STORE_ID/u],
    ["HELIX_COLD_S3_BUCKET", /HELIX_COLD_S3_BUCKET/u],
    ["HELIX_COLD_S3_REGION", /HELIX_COLD_S3_REGION/u],
    ["HELIX_COLD_S3_ACCESS_KEY_ID", /HELIX_COLD_S3_ACCESS_KEY_ID/u],
    ["HELIX_COLD_S3_SECRET_ACCESS_KEY", /HELIX_COLD_S3_SECRET_ACCESS_KEY/u],
    ["HELIX_MAX_OBJECT_BYTES", /HELIX_MAX_OBJECT_BYTES/u],
    ["HELIX_CUSTODY_REQUIRED", /HELIX_CUSTODY_REQUIRED/u],
  ] as const)("fails closed when %s is missing", async (name, message) => {
    const env = { ...COMPLETE_ENV };
    delete env[name];
    await expect(initializeHelixVaultFromEnvironment(env, durableFactories())).rejects.toThrow(message);
  });

  it("requires Blob authentication in addition to the private store identity", async () => {
    const env = { ...COMPLETE_ENV };
    delete env.VERCEL_OIDC_TOKEN;
    await expect(initializeHelixVaultFromEnvironment(env, durableFactories())).rejects.toThrow(/Blob authentication/u);
  });

  it("accepts request-context OIDC inside a Vercel Function without an environment token", async () => {
    const env: NodeJS.ProcessEnv = { ...COMPLETE_ENV, VERCEL: "1" };
    delete env.VERCEL_OIDC_TOKEN;
    delete env.HELIX_COLD_S3_BUCKET;
    delete env.HELIX_COLD_S3_REGION;
    delete env.HELIX_COLD_S3_ACCESS_KEY_ID;
    delete env.HELIX_COLD_S3_SECRET_ACCESS_KEY;
    env.S3_BUCKET_NAME = "managed-helix-cold";
    env.AWS_REGION = "us-east-2";
    env.AWS_ROLE_ARN = "arn:aws:iam::123456789012:role/vercel-marketplace-s3";
    const factories = durableFactories();

    await initializeHelixVaultFromEnvironment(env, factories);

    expect(factories.createHot).toHaveBeenCalledOnce();
    expect(factories.createCold).toHaveBeenCalledOnce();
  });

  it("rejects an unbounded or malformed maximum artifact size", async () => {
    await expect(initializeHelixVaultFromEnvironment({
      ...COMPLETE_ENV,
      HELIX_MAX_OBJECT_BYTES: "Infinity",
    }, durableFactories())).rejects.toThrow(/HELIX_MAX_OBJECT_BYTES/u);
    await expect(initializeHelixVaultFromEnvironment({
      ...COMPLETE_ENV,
      HELIX_MAX_OBJECT_BYTES: "9007199254740991",
    }, durableFactories())).rejects.toThrow(/HELIX_MAX_OBJECT_BYTES/u);
  });

  it("refuses a memory authority even when every environment value is present", async () => {
    const factories = durableFactories();
    factories.createAuthority = vi.fn(() => Object.assign(new MemoryHelixIdentityStore(), {
      migrate: vi.fn(async () => undefined),
    }));
    await expect(initializeHelixVaultFromEnvironment(COMPLETE_ENV, factories)).rejects.toThrow(/durable authority/u);
  });

  it("migrates the durable authority only when the lazy initializer is invoked", async () => {
    const factories = durableFactories();
    expect(factories.createAuthority).not.toHaveBeenCalled();
    const vault = await initializeHelixVaultFromEnvironment(COMPLETE_ENV, factories);
    expect(vault).toBeDefined();
    expect(factories.createAuthority).toHaveBeenCalledOnce();
    const authority = vi.mocked(factories.createAuthority).mock.results[0]?.value;
    expect(authority?.migrate).toHaveBeenCalledOnce();
    expect(factories.createHot).toHaveBeenCalledOnce();
    expect(factories.createCold).toHaveBeenCalledOnce();
  });

  it("binds the managed Amazon S3 resource through Vercel OIDC without static keys", async () => {
    const env = { ...COMPLETE_ENV };
    delete env.HELIX_COLD_S3_BUCKET;
    delete env.HELIX_COLD_S3_REGION;
    delete env.HELIX_COLD_S3_ACCESS_KEY_ID;
    delete env.HELIX_COLD_S3_SECRET_ACCESS_KEY;
    env.S3_BUCKET_NAME = "managed-helix-cold";
    env.AWS_REGION = "us-east-2";
    env.AWS_ROLE_ARN = "arn:aws:iam::123456789012:role/vercel-marketplace-s3";
    const factories = durableFactories();

    await initializeHelixVaultFromEnvironment(env, factories);

    expect(factories.createCold).toHaveBeenCalledOnce();
    const options = vi.mocked(factories.createCold).mock.calls[0]?.[0];
    expect(options?.bucket).toBe("managed-helix-cold");
    expect(options?.clientConfig.region).toBe("us-east-2");
    expect(typeof options?.clientConfig.credentials).toBe("function");
  });
});
