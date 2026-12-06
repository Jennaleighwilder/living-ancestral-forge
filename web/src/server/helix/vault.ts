import { createHash } from "node:crypto";

import { canonicalHelixJson } from "./canonical";
import {
  HelixDepositMetadataSchema,
  HelixError,
  computeIdentityRungChainHead,
  type HelixDepositRequest,
  type HelixDepositResult,
  type HelixLocationReceipt,
  type HelixMaterializationState,
  type HelixObjectIdentity,
  type HelixRecoveryReceipt,
  type HelixTransitionReceipt,
} from "./contracts";
import type {
  HelixIdentityStore,
  HelixRecoveryCommand,
  HelixTransitionCommand,
  StoredHelixObject,
} from "./identity-store";
import {
  validateObjectPut,
  type HelixObjectStore,
} from "./object-store";

export interface ForgeHelixVaultOptions {
  readonly authority: HelixIdentityStore;
  readonly hot: HelixObjectStore;
  readonly cold: HelixObjectStore;
  readonly maximumBytes: number;
  readonly now: () => string;
}

interface TransitionBuild {
  readonly nextIdentity: HelixObjectIdentity;
  readonly transition: HelixTransitionReceipt;
}

function canonicalDigest(value: unknown): string {
  return `sha256:${createHash("sha256").update(canonicalHelixJson(value), "utf8").digest("hex")}`;
}

function storageFailure(error: unknown, custodian: "hot" | "cold"): HelixError {
  if (error instanceof HelixError) return error;
  return new HelixError(
    custodian === "hot" ? "HOT_CUSTODY_FAILED" : "COLD_CUSTODY_FAILED",
    `${custodian} custody operation failed`,
    { cause: error },
  );
}

export class ForgeHelixVault {
  private readonly authority: HelixIdentityStore;
  private readonly hot: HelixObjectStore;
  private readonly cold: HelixObjectStore;
  private readonly maximumBytes: number;
  private readonly now: () => string;

  constructor(options: ForgeHelixVaultOptions) {
    if (options.hot.custodian !== "hot" || options.cold.custodian !== "cold") {
      throw new HelixError("CONFIGURATION_MISSING", "Vault custodians are wired to the wrong roles");
    }
    this.authority = options.authority;
    this.hot = options.hot;
    this.cold = options.cold;
    this.maximumBytes = options.maximumBytes;
    this.now = options.now;
  }

  async deposit(request: HelixDepositRequest): Promise<HelixDepositResult> {
    const metadataResult = HelixDepositMetadataSchema.safeParse(request.metadata);
    if (!metadataResult.success) {
      throw new HelixError("INVALID_METADATA", "Deposit metadata is invalid", { cause: metadataResult.error });
    }
    const metadata = metadataResult.data;
    const validated = validateObjectPut({
      bytes: request.bytes,
      objectSha256: metadata.object_sha256,
      byteCount: metadata.byte_count,
      mediaType: metadata.media_type,
    }, this.maximumBytes);

    const registration = await this.authority.register({
      metadata,
      registeredAt: this.now(),
    });
    if (registration.status === "CONFLICT") {
      throw new HelixError("OBJECT_CONFLICT", "Digest is already bound to different semantic metadata");
    }
    let current = registration.record;
    if (current.identity.state === "QUARANTINED") {
      throw new HelixError("OBJECT_QUARANTINED", "Quarantined objects cannot be deposited");
    }
    if (current.identity.state === "RETIRED") {
      throw new HelixError("OBJECT_RETIRED", "Retired objects cannot be deposited");
    }

    const putRequest = {
      bytes: validated.bytes,
      objectSha256: validated.objectSha256,
      byteCount: validated.byteCount,
      mediaType: validated.mediaType,
    };
    const [hotAttempt, coldAttempt] = await Promise.allSettled([
      this.hot.put(putRequest),
      this.cold.put(putRequest),
    ]);

    if (hotAttempt.status === "rejected" || coldAttempt.status === "rejected") {
      const hotLocation = hotAttempt.status === "fulfilled" ? hotAttempt.value : null;
      const coldLocation = coldAttempt.status === "fulfilled" ? coldAttempt.value : null;
      if ((hotLocation || coldLocation)
        && current.identity.state !== "MATERIALIZED_VERIFIED") {
        const failureState: HelixMaterializationState = coldLocation && !hotLocation
          ? "REMOTE_ONLY"
          : "DEGRADED";
        if (current.identity.state !== failureState) {
          await this.tryTransition(current, failureState, hotLocation, coldLocation);
        }
      }
      if (hotAttempt.status === "rejected") throw storageFailure(hotAttempt.reason, "hot");
      throw storageFailure((coldAttempt as PromiseRejectedResult).reason, "cold");
    }

    if (current.identity.state === "MATERIALIZED_VERIFIED") {
      return this.depositResult(current);
    }

    const transition = this.buildTransition(
      current.identity,
      "MATERIALIZED_VERIFIED",
      hotAttempt.value,
      coldAttempt.value,
      this.now(),
    );
    const result = await this.authority.compareAndSwap({
      objectSha256: current.identity.object_sha256,
      expectedChainHead: current.identity.chain_head,
      ...transition,
    });
    if (result === "COMMITTED") {
      current = await this.requireRecord(current.identity.object_sha256);
      return this.depositResult(current);
    }
    if (result === "STALE_CHAIN_HEAD") {
      current = await this.requireRecord(current.identity.object_sha256);
      if (current.identity.state === "MATERIALIZED_VERIFIED") return this.depositResult(current);
    }
    throw new HelixError("IDENTITY_NOT_DURABLE", `Authority refused verified custody commit: ${result}`);
  }

  async read(objectSha256: string): Promise<Uint8Array> {
    let current = await this.requireRecord(objectSha256);
    if (current.identity.state === "QUARANTINED") {
      throw new HelixError("OBJECT_QUARANTINED", "Quarantined objects cannot be released");
    }
    if (current.identity.state === "RETIRED") {
      throw new HelixError("OBJECT_RETIRED", "Retired objects cannot be released");
    }
    if (current.identity.state !== "MATERIALIZED_VERIFIED" || !current.hot || !current.cold) {
      throw new HelixError("IDENTITY_NOT_DURABLE", "Object is not in dual-custody verified state");
    }

    try {
      return await this.hot.read({
        objectSha256: current.identity.object_sha256,
        byteCount: current.identity.byte_count,
      });
    } catch (error) {
      if (!(error instanceof HelixError) || error.code !== "OBJECT_MISSING") {
        await this.quarantine(current);
        throw new HelixError("OBJECT_QUARANTINED", "Hot custody is corrupt or unverifiable", { cause: error });
      }
    }

    let coldBytes: Uint8Array;
    try {
      coldBytes = await this.cold.read({
        objectSha256: current.identity.object_sha256,
        byteCount: current.identity.byte_count,
      });
    } catch (error) {
      await this.quarantine(current);
      throw new HelixError("OBJECT_QUARANTINED", "Cold recovery evidence is missing or corrupt", { cause: error });
    }

    const remoteOnly = this.buildTransition(
      current.identity,
      "REMOTE_ONLY",
      null,
      current.cold,
      this.now(),
    );
    const degradeResult = await this.authority.compareAndSwap({
      objectSha256: current.identity.object_sha256,
      expectedChainHead: current.identity.chain_head,
      ...remoteOnly,
    });
    if (degradeResult === "COMMITTED") {
      current = await this.requireRecord(current.identity.object_sha256);
    } else if (degradeResult === "STALE_CHAIN_HEAD") {
      current = await this.requireRecord(current.identity.object_sha256);
      if (current.identity.state === "MATERIALIZED_VERIFIED") {
        return this.hot.read({
          objectSha256: current.identity.object_sha256,
          byteCount: current.identity.byte_count,
        });
      }
    } else {
      throw new HelixError("IDENTITY_NOT_DURABLE", `Authority refused REMOTE_ONLY transition: ${degradeResult}`);
    }
    if (current.identity.state !== "REMOTE_ONLY" || !current.cold) {
      throw new HelixError("IDENTITY_NOT_DURABLE", "Recovery lost its cold-only authority state");
    }

    let restoredHot: HelixLocationReceipt;
    try {
      restoredHot = await this.hot.put({
        bytes: coldBytes,
        objectSha256: current.identity.object_sha256,
        byteCount: current.identity.byte_count,
        mediaType: current.identity.media_type,
      });
      await this.hot.read({
        objectSha256: current.identity.object_sha256,
        byteCount: current.identity.byte_count,
      });
    } catch (error) {
      await this.quarantine(current);
      throw new HelixError("OBJECT_QUARANTINED", "Immutable hot restoration failed", { cause: error });
    }

    const recovery = this.buildRecovery(current.identity, current.cold, restoredHot, this.now());
    const recoveryResult = await this.authority.appendRecovery({
      objectSha256: current.identity.object_sha256,
      expectedChainHead: current.identity.chain_head,
      ...recovery,
    } satisfies HelixRecoveryCommand);
    if (recoveryResult === "COMMITTED") return new Uint8Array(coldBytes);
    if (recoveryResult === "STALE_CHAIN_HEAD") {
      const latest = await this.requireRecord(current.identity.object_sha256);
      if (latest.identity.state === "MATERIALIZED_VERIFIED") {
        return this.hot.read({
          objectSha256: latest.identity.object_sha256,
          byteCount: latest.identity.byte_count,
        });
      }
    }
    throw new HelixError("IDENTITY_NOT_DURABLE", `Authority refused recovery append: ${recoveryResult}`);
  }

  private buildTransition(
    current: HelixObjectIdentity,
    toState: HelixMaterializationState,
    hot: HelixLocationReceipt | null,
    cold: HelixLocationReceipt | null,
    issuedAt: string,
  ): TransitionBuild {
    const chainHead = computeIdentityRungChainHead({
      schema: "helix.rung/v1",
      object_sha256: current.object_sha256,
      byte_count: current.byte_count,
      media_type: current.media_type,
      semantic_role: current.semantic_role,
      run_id: current.run_id,
      generation: current.generation,
      parent_object_sha256: current.parent_object_sha256,
      prior_chain_head: current.chain_head,
      hot,
      cold,
      state: toState,
      issued_at: issuedAt,
    });
    const receiptId = canonicalDigest({
      schema: "helix.transition-id/v1",
      object_sha256: current.object_sha256,
      prior_chain_head: current.chain_head,
      chain_head: chainHead,
      from_state: current.state,
      to_state: toState,
      hot,
      cold,
      issued_at: issuedAt,
    });
    return {
      nextIdentity: {
        ...current,
        state: toState,
        chain_head: chainHead,
        updated_at: issuedAt,
      },
      transition: {
        schema: "helix.transition/v1",
        receipt_id: receiptId,
        object_sha256: current.object_sha256,
        prior_chain_head: current.chain_head,
        chain_head: chainHead,
        from_state: current.state,
        to_state: toState,
        hot,
        cold,
        issued_at: issuedAt,
      },
    };
  }

  private buildRecovery(
    current: HelixObjectIdentity,
    source: HelixLocationReceipt,
    restored: HelixLocationReceipt,
    recoveredAt: string,
  ): { readonly nextIdentity: HelixObjectIdentity; readonly recovery: HelixRecoveryReceipt } {
    const chainHead = computeIdentityRungChainHead({
      schema: "helix.rung/v1",
      object_sha256: current.object_sha256,
      byte_count: current.byte_count,
      media_type: current.media_type,
      semantic_role: current.semantic_role,
      run_id: current.run_id,
      generation: current.generation,
      parent_object_sha256: current.parent_object_sha256,
      prior_chain_head: current.chain_head,
      hot: restored,
      cold: source,
      state: "MATERIALIZED_VERIFIED",
      issued_at: recoveredAt,
    });
    const receiptId = canonicalDigest({
      schema: "helix.recovery-id/v1",
      object_sha256: current.object_sha256,
      prior_chain_head: current.chain_head,
      chain_head: chainHead,
      source_location: source,
      restored_location: restored,
      recovered_at: recoveredAt,
    });
    return {
      nextIdentity: {
        ...current,
        state: "MATERIALIZED_VERIFIED",
        chain_head: chainHead,
        updated_at: recoveredAt,
      },
      recovery: {
        schema: "helix.recovery/v1",
        receipt_id: receiptId,
        object_sha256: current.object_sha256,
        prior_chain_head: current.chain_head,
        chain_head: chainHead,
        source: "cold",
        restored: "hot",
        source_location: source,
        restored_location: restored,
        recovered_at: recoveredAt,
      },
    };
  }

  private async tryTransition(
    current: StoredHelixObject,
    toState: HelixMaterializationState,
    hot: HelixLocationReceipt | null,
    cold: HelixLocationReceipt | null,
  ): Promise<void> {
    const built = this.buildTransition(current.identity, toState, hot, cold, this.now());
    await this.authority.compareAndSwap({
      objectSha256: current.identity.object_sha256,
      expectedChainHead: current.identity.chain_head,
      ...built,
    } satisfies HelixTransitionCommand);
  }

  private async quarantine(current: StoredHelixObject): Promise<void> {
    if (current.identity.state === "QUARANTINED") return;
    if (current.identity.state === "RETIRED") return;
    const built = this.buildTransition(
      current.identity,
      "QUARANTINED",
      current.hot,
      current.cold,
      this.now(),
    );
    await this.authority.compareAndSwap({
      objectSha256: current.identity.object_sha256,
      expectedChainHead: current.identity.chain_head,
      ...built,
    });
  }

  private async requireRecord(objectSha256: string): Promise<StoredHelixObject> {
    const record = await this.authority.read(objectSha256);
    if (!record) throw new HelixError("OBJECT_MISSING", "Object has no Helix authority record");
    return record;
  }

  private depositResult(record: StoredHelixObject): HelixDepositResult {
    const transition = record.transitions.at(-1);
    if (!transition) {
      throw new HelixError("IDENTITY_NOT_DURABLE", "Verified identity has no transition receipt");
    }
    return { identity: record.identity, transition };
  }
}
