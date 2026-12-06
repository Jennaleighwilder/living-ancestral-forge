import { createHash } from "node:crypto";
import {
  lstat,
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  HelixError,
  helixObjectKey,
  type HelixDepositMetadata,
} from "./contracts";
import { HelixMaterializer } from "./materializer";
import { MemoryHelixIdentityStore } from "./memory-identity-store";
import { MemoryHelixObjectStore } from "./memory-object-store";
import { ForgeHelixVault } from "./vault";

const roots: string[] = [];
const encoder = new TextEncoder();
const RUN_ID = `sha256:${"b".repeat(64)}`;

function digest(bytes: Uint8Array): string {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

function metadata(bytes: Uint8Array, parent: string | null): HelixDepositMetadata {
  return {
    object_sha256: digest(bytes),
    byte_count: bytes.byteLength,
    media_type: "application/octet-stream",
    semantic_role: "source-capsule",
    run_id: RUN_ID,
    generation: parent ? 1 : 0,
    parent_object_sha256: parent,
  };
}

function clock(): () => string {
  let tick = 0;
  return () => new Date(Date.UTC(2026, 11, 6, 4, 0, tick++)).toISOString();
}

async function tempRoot(prefix = "helix-materializer-"): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), prefix));
  roots.push(root);
  return root;
}

function expectCode(code: HelixError["code"]): (error: unknown) => boolean {
  return (error) => error instanceof HelixError && error.code === code;
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function depositedFixture() {
  const now = clock();
  const authority = new MemoryHelixIdentityStore();
  const hot = new MemoryHelixObjectStore({
    custodian: "hot",
    provider: "vercel-blob",
    maximumBytes: 1024,
    now,
  });
  const cold = new MemoryHelixObjectStore({
    custodian: "cold",
    provider: "s3-compatible",
    maximumBytes: 1024,
    now,
  });
  const vault = new ForgeHelixVault({ authority, hot, cold, maximumBytes: 1024, now });
  const parentBytes = encoder.encode("parent-capsule");
  const childBytes = encoder.encode("child-capsule");
  const parentMetadata = metadata(parentBytes, null);
  const childMetadata = metadata(childBytes, parentMetadata.object_sha256);
  await vault.deposit({ bytes: parentBytes, metadata: parentMetadata });
  await vault.deposit({ bytes: childBytes, metadata: childMetadata });
  return { authority, vault, parentBytes, childBytes, parentMetadata, childMetadata };
}

describe("HelixMaterializer", () => {
  it("resolves the full parent chain and atomically materializes verified bytes", async () => {
    const fixture = await depositedFixture();
    const root = await tempRoot();
    const materializer = new HelixMaterializer({
      authority: fixture.authority,
      reader: fixture.vault,
      maximumBytes: 1024,
    });
    const result = await materializer.materialize(fixture.childMetadata.object_sha256, root);
    expect(result.map((entry) => entry.objectSha256)).toEqual([
      fixture.parentMetadata.object_sha256,
      fixture.childMetadata.object_sha256,
    ]);
    expect(result.every((entry) => entry.reused === false)).toBe(true);
    expect(await readFile(join(root, helixObjectKey(fixture.parentMetadata.object_sha256))))
      .toEqual(Buffer.from(fixture.parentBytes));
    expect(await readFile(join(root, helixObjectKey(fixture.childMetadata.object_sha256))))
      .toEqual(Buffer.from(fixture.childBytes));
    expect((await stat(result[1].path)).mode & 0o777).toBe(0o400);
  });

  it("reuses an existing verified target and rejects an existing corrupt target", async () => {
    const fixture = await depositedFixture();
    const root = await tempRoot();
    const materializer = new HelixMaterializer({
      authority: fixture.authority,
      reader: fixture.vault,
      maximumBytes: 1024,
    });
    await materializer.materialize(fixture.childMetadata.object_sha256, root);
    const reused = await materializer.materialize(fixture.childMetadata.object_sha256, root);
    expect(reused.every((entry) => entry.reused)).toBe(true);

    const corruptRoot = await tempRoot();
    const target = join(corruptRoot, helixObjectKey(fixture.childMetadata.object_sha256));
    await mkdir(join(target, ".."), { recursive: true });
    await writeFile(target, "corrupt");
    await expect(materializer.materialize(fixture.childMetadata.object_sha256, corruptRoot))
      .rejects.toSatisfy(expectCode("OBJECT_CONFLICT"));
    expect(await readFile(target, "utf8")).toBe("corrupt");
  });

  it("rejects iCloud-managed destinations before downloading bytes", async () => {
    const fixture = await depositedFixture();
    let reads = 0;
    const materializer = new HelixMaterializer({
      authority: fixture.authority,
      reader: {
        async read(objectSha256) {
          reads += 1;
          return fixture.vault.read(objectSha256);
        },
      },
      maximumBytes: 1024,
    });
    const root = await tempRoot();
    const fakeICloud = join(root, "Library", "Mobile Documents", "com~apple~CloudDocs", "uncoil");
    await expect(materializer.materialize(fixture.childMetadata.object_sha256, fakeICloud))
      .rejects.toSatisfy(expectCode("LOCAL_MATERIALIZATION_UNSAFE"));
    expect(reads).toBe(0);
  });

  it("rejects a symlinked destination root and traversal-shaped identity", async () => {
    const fixture = await depositedFixture();
    const root = await tempRoot();
    const real = join(root, "real");
    const linked = join(root, "linked");
    await mkdir(real);
    await symlink(real, linked);
    const materializer = new HelixMaterializer({
      authority: fixture.authority,
      reader: fixture.vault,
      maximumBytes: 1024,
    });
    await expect(materializer.materialize(fixture.childMetadata.object_sha256, linked))
      .rejects.toSatisfy(expectCode("LOCAL_MATERIALIZATION_UNSAFE"));
    await expect(materializer.materialize("../../escape", real))
      .rejects.toSatisfy(expectCode("INVALID_DIGEST"));
  });

  it("removes only its owned partial file when promotion is interrupted", async () => {
    const fixture = await depositedFixture();
    const root = await tempRoot();
    const materializer = new HelixMaterializer({
      authority: fixture.authority,
      reader: fixture.vault,
      maximumBytes: 1024,
      failpoint(phase) {
        if (phase === "before-promote") throw new Error("simulated interruption");
      },
    });
    await expect(materializer.materialize(fixture.childMetadata.object_sha256, root)).rejects.toThrow(
      "simulated interruption",
    );
    const parent = join(root, "helix", "v1", "sha256");
    const entries = await readdir(parent, { recursive: true });
    expect(entries.some((entry) => entry.includes(".partial-"))).toBe(false);
    const childTarget = join(root, helixObjectKey(fixture.childMetadata.object_sha256));
    await expect(lstat(childTarget)).rejects.toMatchObject({ code: "ENOENT" });
  });
});
