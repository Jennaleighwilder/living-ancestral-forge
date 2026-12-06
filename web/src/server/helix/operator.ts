import {
  HelixDigestSchema,
  HelixError,
  HelixObjectKeySchema,
  type HelixMaterializationState,
} from "./contracts";
import type {
  HelixIdentityCatalog,
  StoredHelixObject,
} from "./identity-store";
import type { HelixObjectCatalog } from "./object-store";
import { ForgeHelixVault } from "./vault";

const MAX_PAGE_SIZE = 100;
const MAX_SCAN_OBJECTS = 1_000;

type CustodyObservation =
  | { readonly status: "MATCH"; readonly bytes: Uint8Array }
  | { readonly status: "MISSING" | "CORRUPT" };

export interface HelixOperatorDependencies {
  readonly authority: HelixIdentityCatalog;
  readonly hot: HelixObjectCatalog;
  readonly cold: HelixObjectCatalog;
  readonly vault: ForgeHelixVault;
  readonly maximumBytes: number;
}

export interface HelixReconcileOptions {
  readonly pageSize: number;
  readonly maxObjects: number;
  readonly repair?: {
    readonly objectSha256: string;
    readonly expectedChainHead: string;
  };
}

export interface HelixReconcileObjectReport {
  readonly object_sha256: string;
  readonly authority_state: HelixMaterializationState;
  readonly hot: CustodyObservation["status"];
  readonly cold: CustodyObservation["status"];
  readonly action:
    | "HEALTHY"
    | "WOULD_REPAIR"
    | "REPAIRED"
    | "WOULD_RECOVER_HOT"
    | "RECOVERED_HOT"
    | "COLD_REPAIR_REQUIRED"
    | "QUARANTINE_REQUIRED"
    | "NO_RECOVERY_SOURCE";
}

export interface HelixReconcileReport {
  readonly schema: "helix.reconcile-report/v1";
  readonly dry_run: boolean;
  readonly scanned_objects: number;
  readonly scan_truncated: boolean;
  readonly objects: readonly HelixReconcileObjectReport[];
  readonly orphans: readonly {
    readonly custodian: "hot" | "cold";
    readonly object_key: string;
  }[];
}

function validateBounds(pageSize: number, maxObjects: number): void {
  if (!Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > MAX_PAGE_SIZE) {
    throw new HelixError("CONFIGURATION_MISSING", `pageSize must be between 1 and ${MAX_PAGE_SIZE}`);
  }
  if (!Number.isSafeInteger(maxObjects) || maxObjects < 1 || maxObjects > MAX_SCAN_OBJECTS) {
    throw new HelixError("CONFIGURATION_MISSING", `maxObjects must be between 1 and ${MAX_SCAN_OBJECTS}`);
  }
}

function metadata(record: StoredHelixObject) {
  const identity = record.identity;
  return {
    object_sha256: identity.object_sha256,
    byte_count: identity.byte_count,
    media_type: identity.media_type,
    semantic_role: identity.semantic_role,
    run_id: identity.run_id,
    generation: identity.generation,
    parent_object_sha256: identity.parent_object_sha256,
  } as const;
}

async function observe(
  store: HelixObjectCatalog,
  record: StoredHelixObject,
): Promise<CustodyObservation> {
  try {
    return {
      status: "MATCH",
      bytes: await store.read({
        objectSha256: record.identity.object_sha256,
        byteCount: record.identity.byte_count,
      }),
    };
  } catch (error) {
    if (error instanceof HelixError && error.code === "OBJECT_MISSING") return { status: "MISSING" };
    return { status: "CORRUPT" };
  }
}

async function catalogKeys(
  store: HelixObjectCatalog,
  pageSize: number,
  maxObjects: number,
): Promise<{ readonly keys: readonly string[]; readonly truncated: boolean }> {
  const keys: string[] = [];
  let cursor: string | null = null;
  do {
    const page = await store.listPage({ cursor, limit: Math.min(pageSize, maxObjects - keys.length) });
    for (const key of page.objectKeys) keys.push(HelixObjectKeySchema.parse(key));
    cursor = page.nextCursor;
  } while (cursor !== null && keys.length < maxObjects);
  return { keys, truncated: cursor !== null };
}

export class HelixReconciler {
  constructor(private readonly dependencies: HelixOperatorDependencies) {}

  async run(options: HelixReconcileOptions): Promise<HelixReconcileReport> {
    validateBounds(options.pageSize, options.maxObjects);
    const repairTarget = options.repair ? {
      objectSha256: HelixDigestSchema.parse(options.repair.objectSha256),
      expectedChainHead: HelixDigestSchema.parse(options.repair.expectedChainHead),
    } : null;
    const records: StoredHelixObject[] = [];
    let afterObjectSha256: string | null = null;
    do {
      const page = await this.dependencies.authority.listPage({
        afterObjectSha256,
        limit: Math.min(options.pageSize, options.maxObjects - records.length),
      });
      records.push(...page.records);
      afterObjectSha256 = page.nextCursor;
    } while (afterObjectSha256 !== null && records.length < options.maxObjects);
    const scanTruncated = afterObjectSha256 !== null;
    const reports: HelixReconcileObjectReport[] = [];

    for (const record of records) {
      const [hot, cold] = await Promise.all([
        observe(this.dependencies.hot, record),
        observe(this.dependencies.cold, record),
      ]);
      const selectedForRepair = repairTarget?.objectSha256 === record.identity.object_sha256;
      if (selectedForRepair && repairTarget.expectedChainHead !== record.identity.chain_head) {
        throw new HelixError("STALE_CHAIN_HEAD", "Reconciliation repair chain head does not match authority");
      }
      reports.push(await this.reconcileOne(record, hot, cold, selectedForRepair));
    }
    if (repairTarget && !records.some((record) => record.identity.object_sha256 === repairTarget.objectSha256)) {
      throw new HelixError("OBJECT_MISSING", "Targeted reconciliation object was not found within the bounded scan");
    }

    const [hotCatalog, coldCatalog] = await Promise.all([
      catalogKeys(this.dependencies.hot, options.pageSize, options.maxObjects),
      catalogKeys(this.dependencies.cold, options.pageSize, options.maxObjects),
    ]);
    const authorityKeys = new Set(records.map((record) => {
      const hex = record.identity.object_sha256.slice("sha256:".length);
      return `helix/v1/sha256/${hex.slice(0, 2)}/${hex}`;
    }));
    const orphans = scanTruncated || hotCatalog.truncated || coldCatalog.truncated
      ? []
      : [
        ...hotCatalog.keys.filter((key) => !authorityKeys.has(key)).map((object_key) => ({
          custodian: "hot" as const,
          object_key,
        })),
        ...coldCatalog.keys.filter((key) => !authorityKeys.has(key)).map((object_key) => ({
          custodian: "cold" as const,
          object_key,
        })),
      ];
    return {
      schema: "helix.reconcile-report/v1",
      dry_run: repairTarget === null,
      scanned_objects: records.length,
      scan_truncated: scanTruncated || hotCatalog.truncated || coldCatalog.truncated,
      objects: reports,
      orphans,
    };
  }

  private async reconcileOne(
    record: StoredHelixObject,
    hot: CustodyObservation,
    cold: CustodyObservation,
    repair: boolean,
  ): Promise<HelixReconcileObjectReport> {
    const base = {
      object_sha256: record.identity.object_sha256,
      authority_state: record.identity.state,
      hot: hot.status,
      cold: cold.status,
    } as const;
    if (hot.status === "CORRUPT" || cold.status === "CORRUPT") {
      return { ...base, action: "QUARANTINE_REQUIRED" };
    }
    if (record.identity.state === "MATERIALIZED_VERIFIED") {
      if (hot.status === "MATCH" && cold.status === "MATCH") return { ...base, action: "HEALTHY" };
      if (hot.status === "MISSING" && cold.status === "MATCH") {
        if (!repair) return { ...base, action: "WOULD_RECOVER_HOT" };
        await this.dependencies.vault.read(record.identity.object_sha256);
        return { ...base, authority_state: "MATERIALIZED_VERIFIED", hot: "MATCH", action: "RECOVERED_HOT" };
      }
      if (cold.status === "MISSING") return { ...base, action: "COLD_REPAIR_REQUIRED" };
      return { ...base, action: "NO_RECOVERY_SOURCE" };
    }
    const source = hot.status === "MATCH" ? hot.bytes : cold.status === "MATCH" ? cold.bytes : null;
    if (!source) return { ...base, action: "NO_RECOVERY_SOURCE" };
    if (!repair) return { ...base, action: "WOULD_REPAIR" };
    const result = await this.dependencies.vault.deposit({ bytes: source, metadata: metadata(record) });
    return {
      ...base,
      authority_state: result.identity.state,
      hot: "MATCH",
      cold: "MATCH",
      action: "REPAIRED",
    };
  }
}

export interface HelixColdRecoveryOptions {
  readonly objectSha256: string;
  readonly expectedChainHead: string;
  readonly dryRun: boolean;
}

export class HelixColdRecoveryOperator {
  constructor(private readonly dependencies: HelixOperatorDependencies) {}

  async run(options: HelixColdRecoveryOptions): Promise<{
    readonly schema: "helix.cold-recovery-report/v1";
    readonly object_sha256: string;
    readonly action: "ALREADY_PRESENT" | "WOULD_RECOVER_HOT" | "RECOVERED_HOT";
    readonly receipt_id: string | null;
  }> {
    const objectSha256 = HelixDigestSchema.parse(options.objectSha256);
    const expectedChainHead = HelixDigestSchema.parse(options.expectedChainHead);
    const record = await this.dependencies.authority.read(objectSha256);
    if (!record) throw new HelixError("OBJECT_MISSING", "Cold recovery object is absent from authority");
    if (record.identity.chain_head !== expectedChainHead) {
      throw new HelixError("STALE_CHAIN_HEAD", "Cold recovery chain head does not match authority");
    }
    const cold = await observe(this.dependencies.cold, record);
    if (cold.status !== "MATCH") {
      throw new HelixError("CUSTODY_UNVERIFIED", "Cold recovery source is missing or corrupt");
    }
    const hot = await observe(this.dependencies.hot, record);
    if (hot.status === "CORRUPT") {
      throw new HelixError("OBJECT_QUARANTINED", "Immutable hot key is occupied by corrupt bytes");
    }
    if (hot.status === "MATCH") {
      return {
        schema: "helix.cold-recovery-report/v1",
        object_sha256: objectSha256,
        action: "ALREADY_PRESENT",
        receipt_id: null,
      };
    }
    if (options.dryRun) {
      return {
        schema: "helix.cold-recovery-report/v1",
        object_sha256: objectSha256,
        action: "WOULD_RECOVER_HOT",
        receipt_id: null,
      };
    }

    if (record.identity.state === "MATERIALIZED_VERIFIED") {
      await this.dependencies.vault.read(objectSha256);
    } else {
      await this.dependencies.vault.deposit({ bytes: cold.bytes, metadata: metadata(record) });
    }
    const restored = await this.dependencies.authority.read(objectSha256);
    if (!restored || restored.identity.state !== "MATERIALIZED_VERIFIED") {
      throw new HelixError("IDENTITY_NOT_DURABLE", "Cold recovery did not restore dual custody");
    }
    const receiptId = restored.recoveries.at(-1)?.receipt_id
      ?? restored.transitions.at(-1)?.receipt_id
      ?? null;
    return {
      schema: "helix.cold-recovery-report/v1",
      object_sha256: objectSha256,
      action: "RECOVERED_HOT",
      receipt_id: receiptId,
    };
  }
}
