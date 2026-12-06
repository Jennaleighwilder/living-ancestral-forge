import { randomUUID } from "node:crypto";
import {
  link,
  lstat,
  mkdir,
  open,
  readFile,
  realpath,
  rm,
  stat,
} from "node:fs/promises";
import {
  dirname,
  isAbsolute,
  relative,
  resolve,
  sep,
} from "node:path";

import {
  HelixDigestSchema,
  HelixError,
  helixObjectKey,
  type HelixObjectIdentity,
} from "./contracts";
import type { HelixIdentityStore } from "./identity-store";
import { verifyObjectBytes } from "./object-store";

export interface HelixMaterializationReader {
  read(objectSha256: string): Promise<Uint8Array>;
}

export type HelixMaterializerPhase =
  | "after-temp-fsync"
  | "before-promote"
  | "after-promote"
  | "after-directory-fsync";

export interface HelixMaterializerOptions {
  readonly authority: HelixIdentityStore;
  readonly reader: HelixMaterializationReader;
  readonly maximumBytes: number;
  readonly failpoint?: (phase: HelixMaterializerPhase) => void | Promise<void>;
}

export interface HelixLocalMaterializationReceipt {
  readonly objectSha256: string;
  readonly byteCount: number;
  readonly path: string;
  readonly reused: boolean;
}

function isICloudManagedPath(path: string): boolean {
  const normalized = path.replaceAll("\\", "/").toLowerCase();
  return normalized.includes("/library/mobile documents/")
    || normalized.includes("/mobile documents/com~apple~clouddocs/")
    || normalized.includes("/icloud drive/")
    || normalized.endsWith("/icloud drive");
}

function isErrno(error: unknown, code: string): boolean {
  return error instanceof Error && Reflect.get(error, "code") === code;
}

export class HelixMaterializer {
  private readonly authority: HelixIdentityStore;
  private readonly reader: HelixMaterializationReader;
  private readonly maximumBytes: number;
  private readonly failpoint?: (phase: HelixMaterializerPhase) => void | Promise<void>;

  constructor(options: HelixMaterializerOptions) {
    if (!Number.isSafeInteger(options.maximumBytes) || options.maximumBytes < 0) {
      throw new HelixError("CONFIGURATION_MISSING", "Materializer maximumBytes is invalid");
    }
    this.authority = options.authority;
    this.reader = options.reader;
    this.maximumBytes = options.maximumBytes;
    this.failpoint = options.failpoint;
  }

  async materialize(
    objectSha256Input: string,
    destinationRootInput: string,
  ): Promise<readonly HelixLocalMaterializationReceipt[]> {
    const digest = HelixDigestSchema.safeParse(objectSha256Input);
    if (!digest.success) {
      throw new HelixError("INVALID_DIGEST", "Uncoil requires one canonical object digest");
    }
    const root = await this.prepareRoot(destinationRootInput);
    const closure = await this.resolveParentClosure(digest.data);
    const receipts: HelixLocalMaterializationReceipt[] = [];
    for (const identity of closure) {
      receipts.push(await this.materializeOne(identity, root));
    }
    return receipts;
  }

  private async prepareRoot(input: string): Promise<string> {
    if (!isAbsolute(input) || isICloudManagedPath(input)) {
      throw new HelixError(
        "LOCAL_MATERIALIZATION_UNSAFE",
        "Uncoil destination must be an absolute non-iCloud path",
      );
    }
    const requested = resolve(input);
    try {
      const existing = await lstat(requested);
      if (existing.isSymbolicLink() || !existing.isDirectory()) {
        throw new HelixError("LOCAL_MATERIALIZATION_UNSAFE", "Uncoil root must be a real directory");
      }
    } catch (error) {
      if (!isErrno(error, "ENOENT")) throw error;
      await mkdir(requested, { recursive: true, mode: 0o700 });
    }
    const rootStat = await lstat(requested);
    if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
      throw new HelixError("LOCAL_MATERIALIZATION_UNSAFE", "Uncoil root resolved through a symlink");
    }
    return realpath(requested);
  }

  private async resolveParentClosure(objectSha256: string): Promise<readonly HelixObjectIdentity[]> {
    const reversed: HelixObjectIdentity[] = [];
    const seen = new Set<string>();
    let cursor: string | null = objectSha256;
    while (cursor) {
      if (seen.has(cursor) || seen.size >= 128) {
        throw new HelixError("OBJECT_CORRUPT", "Helix parent strand contains a cycle or exceeds its depth bound");
      }
      seen.add(cursor);
      const record = await this.authority.read(cursor);
      if (!record) throw new HelixError("OBJECT_MISSING", "Helix parent strand is incomplete");
      if (record.identity.state !== "MATERIALIZED_VERIFIED") {
        throw new HelixError("IDENTITY_NOT_DURABLE", "Every uncoiled parent must be dual-custody verified");
      }
      reversed.push(record.identity);
      cursor = record.identity.parent_object_sha256;
    }
    return reversed.reverse();
  }

  private async materializeOne(
    identity: HelixObjectIdentity,
    root: string,
  ): Promise<HelixLocalMaterializationReceipt> {
    const target = resolve(root, helixObjectKey(identity.object_sha256));
    const relativeTarget = relative(root, target);
    if (relativeTarget.startsWith(`..${sep}`) || relativeTarget === ".." || isAbsolute(relativeTarget)) {
      throw new HelixError("LOCAL_MATERIALIZATION_UNSAFE", "Digest path escaped the uncoil root");
    }
    const existing = await this.verifyExisting(target, identity);
    if (existing) return existing;

    const bytes = verifyObjectBytes(
      await this.reader.read(identity.object_sha256),
      identity.object_sha256,
      identity.byte_count,
      this.maximumBytes,
    );
    const parent = dirname(target);
    await mkdir(parent, { recursive: true, mode: 0o700 });
    await this.assertContainedDirectory(parent, root);

    const temporary = `${target}.partial-${randomUUID()}`;
    let promoted = false;
    let handle: Awaited<ReturnType<typeof open>> | null = null;
    try {
      handle = await open(temporary, "wx", 0o600);
      await handle.writeFile(bytes);
      await handle.sync();
      await handle.chmod(0o400);
      await handle.sync();
      await handle.close();
      handle = null;
      await this.failpoint?.("after-temp-fsync");
      await this.failpoint?.("before-promote");
      try {
        await link(temporary, target);
        promoted = true;
      } catch (error) {
        if (!isErrno(error, "EEXIST")) throw error;
        const raced = await this.verifyExisting(target, identity);
        if (!raced) throw new HelixError("OBJECT_CONFLICT", "Uncoil target raced without a verifiable file");
        return raced;
      }
      await rm(temporary, { force: true });
      await this.failpoint?.("after-promote");
      const directory = await open(parent, "r");
      try {
        await directory.sync();
      } finally {
        await directory.close();
      }
      await this.failpoint?.("after-directory-fsync");
      return {
        objectSha256: identity.object_sha256,
        byteCount: identity.byte_count,
        path: target,
        reused: false,
      };
    } finally {
      if (handle) await handle.close().catch(() => undefined);
      if (!promoted) await rm(temporary, { force: true }).catch(() => undefined);
    }
  }

  private async verifyExisting(
    target: string,
    identity: HelixObjectIdentity,
  ): Promise<HelixLocalMaterializationReceipt | null> {
    let targetStat;
    try {
      targetStat = await lstat(target);
    } catch (error) {
      if (isErrno(error, "ENOENT")) return null;
      throw error;
    }
    if (targetStat.isSymbolicLink() || !targetStat.isFile()) {
      throw new HelixError("LOCAL_MATERIALIZATION_UNSAFE", "Existing uncoil target is not a regular file");
    }
    if (targetStat.size > this.maximumBytes) {
      throw new HelixError("OBJECT_CONFLICT", "Existing uncoil target exceeds the object boundary");
    }
    try {
      verifyObjectBytes(
        await readFile(target),
        identity.object_sha256,
        identity.byte_count,
        this.maximumBytes,
      );
    } catch (error) {
      throw new HelixError("OBJECT_CONFLICT", "Existing uncoil target conflicts with the Helix identity", { cause: error });
    }
    return {
      objectSha256: identity.object_sha256,
      byteCount: identity.byte_count,
      path: target,
      reused: true,
    };
  }

  private async assertContainedDirectory(directory: string, root: string): Promise<void> {
    const relativeDirectory = relative(root, directory);
    let cursor = root;
    for (const part of relativeDirectory.split(sep).filter(Boolean)) {
      cursor = resolve(cursor, part);
      const entry = await lstat(cursor);
      if (entry.isSymbolicLink() || !entry.isDirectory()) {
        throw new HelixError("LOCAL_MATERIALIZATION_UNSAFE", "Uncoil path contains a symlink or non-directory");
      }
    }
    const resolvedDirectory = await realpath(directory);
    const containment = relative(root, resolvedDirectory);
    if (containment.startsWith(`..${sep}`) || containment === ".." || isAbsolute(containment)) {
      throw new HelixError("LOCAL_MATERIALIZATION_UNSAFE", "Uncoil directory escaped its verified root");
    }
  }
}
