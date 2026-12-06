import { createHash } from "node:crypto";

import {
  HelixDepositMetadataSchema,
  HelixDigestSchema,
  HelixObjectIdentitySchema,
  HelixRecoveryReceiptSchema,
  HelixTimestampSchema,
  HelixTransitionReceiptSchema,
  computeIdentityRungChainHead,
  type HelixDepositMetadata,
  type HelixLocationReceipt,
  type HelixObjectIdentity,
  type HelixRecoveryReceipt,
  type HelixTransitionReceipt,
} from "./contracts";
import { canonicalHelixJson } from "./canonical";

export interface StoredHelixObject {
  readonly identity: HelixObjectIdentity;
  readonly hot: HelixLocationReceipt | null;
  readonly cold: HelixLocationReceipt | null;
  readonly transitions: readonly HelixTransitionReceipt[];
  readonly recoveries: readonly HelixRecoveryReceipt[];
}

export type HelixSqlRow = Record<string, unknown>;
export type HelixSqlQuery = (
  statement: string,
  parameters?: readonly unknown[],
) => Promise<readonly HelixSqlRow[]>;

export type HelixRegisterResult =
  | { readonly status: "CREATED" | "EXISTING"; readonly record: StoredHelixObject }
  | { readonly status: "CONFLICT"; readonly record: null };

export interface HelixRegisterCommand {
  readonly metadata: HelixDepositMetadata;
  readonly registeredAt: string;
}

export interface HelixTransitionCommand {
  readonly objectSha256: string;
  readonly expectedChainHead: string;
  readonly nextIdentity: HelixObjectIdentity;
  readonly transition: HelixTransitionReceipt;
}

export interface HelixRecoveryCommand {
  readonly objectSha256: string;
  readonly expectedChainHead: string;
  readonly nextIdentity: HelixObjectIdentity;
  readonly recovery: HelixRecoveryReceipt;
}

export type HelixTransitionResult =
  | "COMMITTED"
  | "OBJECT_MISSING"
  | "STALE_CHAIN_HEAD"
  | "DUPLICATE_RECEIPT"
  | "ILLEGAL_TRANSITION"
  | "INVALID_COMMAND";

export type HelixRecoveryResult = HelixTransitionResult;

export interface HelixIdentityStore {
  readonly durability: "memory" | "durable";
  register(command: HelixRegisterCommand): Promise<HelixRegisterResult>;
  read(objectSha256: string): Promise<StoredHelixObject | null>;
  compareAndSwap(command: HelixTransitionCommand): Promise<HelixTransitionResult>;
  appendRecovery(command: HelixRecoveryCommand): Promise<HelixRecoveryResult>;
}

export interface HelixIdentityCatalogRequest {
  readonly afterObjectSha256: string | null;
  readonly limit: number;
}

export interface HelixIdentityCatalogPage {
  readonly records: readonly StoredHelixObject[];
  readonly nextCursor: string | null;
}

export interface HelixIdentityCatalog extends HelixIdentityStore {
  listPage(request: HelixIdentityCatalogRequest): Promise<HelixIdentityCatalogPage>;
}

const LEGAL_TRANSITIONS: Readonly<Record<HelixObjectIdentity["state"], ReadonlySet<HelixObjectIdentity["state"]>>> = {
  REGISTERED: new Set([
    "REMOTE_ONLY",
    "MATERIALIZING",
    "MATERIALIZED_VERIFIED",
    "DEGRADED",
    "QUARANTINED",
    "RETIRED",
  ]),
  REMOTE_ONLY: new Set([
    "MATERIALIZING",
    "MATERIALIZED_VERIFIED",
    "DEGRADED",
    "QUARANTINED",
    "RETIRED",
  ]),
  MATERIALIZING: new Set([
    "MATERIALIZED_VERIFIED",
    "DEGRADED",
    "QUARANTINED",
  ]),
  MATERIALIZED_VERIFIED: new Set([
    "REMOTE_ONLY",
    "DEGRADED",
    "QUARANTINED",
    "RETIRED",
  ]),
  DEGRADED: new Set([
    "MATERIALIZING",
    "MATERIALIZED_VERIFIED",
    "QUARANTINED",
    "RETIRED",
  ]),
  QUARANTINED: new Set(["RETIRED"]),
  RETIRED: new Set(),
};

function sameMetadata(identity: HelixObjectIdentity, metadata: HelixDepositMetadata): boolean {
  return identity.object_sha256 === metadata.object_sha256
    && identity.byte_count === metadata.byte_count
    && identity.media_type === metadata.media_type
    && identity.semantic_role === metadata.semantic_role
    && identity.run_id === metadata.run_id
    && identity.generation === metadata.generation
    && identity.parent_object_sha256 === metadata.parent_object_sha256;
}

export function computeRegistrationChainHead(
  metadataInput: HelixDepositMetadata,
  registeredAtInput: string,
): string {
  const metadata = HelixDepositMetadataSchema.parse(metadataInput);
  const registeredAt = HelixTimestampSchema.parse(registeredAtInput);
  const canonical = canonicalHelixJson({
    schema: "helix.registration/v1",
    ...metadata,
    registered_at: registeredAt,
  });
  return `sha256:${createHash("sha256").update(canonical, "utf8").digest("hex")}`;
}

export function createRegisteredObject(command: HelixRegisterCommand): StoredHelixObject {
  const metadata = HelixDepositMetadataSchema.parse(command.metadata);
  const registeredAt = HelixTimestampSchema.parse(command.registeredAt);
  return {
    identity: HelixObjectIdentitySchema.parse({
      schema: "helix.object/v1",
      ...metadata,
      state: "REGISTERED",
      chain_head: computeRegistrationChainHead(metadata, registeredAt),
      created_at: registeredAt,
      updated_at: registeredAt,
    }),
    hot: null,
    cold: null,
    transitions: [],
    recoveries: [],
  };
}

export function registrationMatches(
  current: StoredHelixObject,
  command: HelixRegisterCommand,
): boolean {
  const metadata = HelixDepositMetadataSchema.safeParse(command.metadata);
  return metadata.success && sameMetadata(current.identity, metadata.data);
}

export function validateTransitionCommand(
  current: StoredHelixObject,
  command: HelixTransitionCommand,
): Exclude<HelixTransitionResult, "COMMITTED" | "OBJECT_MISSING" | "STALE_CHAIN_HEAD" | "DUPLICATE_RECEIPT"> | null {
  const objectSha256 = HelixDigestSchema.safeParse(command.objectSha256);
  const expectedChainHead = HelixDigestSchema.safeParse(command.expectedChainHead);
  const nextIdentity = HelixObjectIdentitySchema.safeParse(command.nextIdentity);
  const transition = HelixTransitionReceiptSchema.safeParse(command.transition);
  if (!objectSha256.success
    || !expectedChainHead.success
    || !nextIdentity.success
    || !transition.success) {
    return "INVALID_COMMAND";
  }
  const next = nextIdentity.data;
  const receipt = transition.data;
  if (!LEGAL_TRANSITIONS[current.identity.state].has(receipt.to_state)) {
    return "ILLEGAL_TRANSITION";
  }
  if (objectSha256.data !== current.identity.object_sha256
    || receipt.object_sha256 !== current.identity.object_sha256
    || receipt.prior_chain_head !== current.identity.chain_head
    || receipt.from_state !== current.identity.state
    || next.object_sha256 !== current.identity.object_sha256
    || next.byte_count !== current.identity.byte_count
    || next.media_type !== current.identity.media_type
    || next.semantic_role !== current.identity.semantic_role
    || next.run_id !== current.identity.run_id
    || next.generation !== current.identity.generation
    || next.parent_object_sha256 !== current.identity.parent_object_sha256
    || next.created_at !== current.identity.created_at
    || next.state !== receipt.to_state
    || next.chain_head !== receipt.chain_head
    || next.updated_at !== receipt.issued_at
    || Date.parse(next.updated_at) < Date.parse(current.identity.updated_at)) {
    return "INVALID_COMMAND";
  }
  const expectedNextHead = computeIdentityRungChainHead({
    schema: "helix.rung/v1",
    object_sha256: current.identity.object_sha256,
    byte_count: current.identity.byte_count,
    media_type: current.identity.media_type,
    semantic_role: current.identity.semantic_role,
    run_id: current.identity.run_id,
    generation: current.identity.generation,
    parent_object_sha256: current.identity.parent_object_sha256,
    prior_chain_head: current.identity.chain_head,
    hot: receipt.hot,
    cold: receipt.cold,
    state: receipt.to_state,
    issued_at: receipt.issued_at,
  });
  return expectedNextHead === receipt.chain_head ? null : "INVALID_COMMAND";
}

const RECOVERABLE_STATES: ReadonlySet<HelixObjectIdentity["state"]> = new Set([
  "REMOTE_ONLY",
  "MATERIALIZING",
  "DEGRADED",
]);

export function validateRecoveryCommand(
  current: StoredHelixObject,
  command: HelixRecoveryCommand,
): Exclude<HelixRecoveryResult, "COMMITTED" | "OBJECT_MISSING" | "STALE_CHAIN_HEAD" | "DUPLICATE_RECEIPT"> | null {
  const objectSha256 = HelixDigestSchema.safeParse(command.objectSha256);
  const expectedChainHead = HelixDigestSchema.safeParse(command.expectedChainHead);
  const nextIdentity = HelixObjectIdentitySchema.safeParse(command.nextIdentity);
  const recovery = HelixRecoveryReceiptSchema.safeParse(command.recovery);
  if (!objectSha256.success
    || !expectedChainHead.success
    || !nextIdentity.success
    || !recovery.success) {
    return "INVALID_COMMAND";
  }
  if (!RECOVERABLE_STATES.has(current.identity.state)) return "ILLEGAL_TRANSITION";

  const next = nextIdentity.data;
  const receipt = recovery.data;
  if (!current.cold
    || canonicalHelixJson(current.cold) !== canonicalHelixJson(receipt.source_location)
    || objectSha256.data !== current.identity.object_sha256
    || receipt.object_sha256 !== current.identity.object_sha256
    || receipt.prior_chain_head !== current.identity.chain_head
    || next.object_sha256 !== current.identity.object_sha256
    || next.byte_count !== current.identity.byte_count
    || next.media_type !== current.identity.media_type
    || next.semantic_role !== current.identity.semantic_role
    || next.run_id !== current.identity.run_id
    || next.generation !== current.identity.generation
    || next.parent_object_sha256 !== current.identity.parent_object_sha256
    || next.created_at !== current.identity.created_at
    || next.state !== "MATERIALIZED_VERIFIED"
    || next.chain_head !== receipt.chain_head
    || next.updated_at !== receipt.recovered_at
    || Date.parse(next.updated_at) < Date.parse(current.identity.updated_at)) {
    return "INVALID_COMMAND";
  }

  const expectedNextHead = computeIdentityRungChainHead({
    schema: "helix.rung/v1",
    object_sha256: current.identity.object_sha256,
    byte_count: current.identity.byte_count,
    media_type: current.identity.media_type,
    semantic_role: current.identity.semantic_role,
    run_id: current.identity.run_id,
    generation: current.identity.generation,
    parent_object_sha256: current.identity.parent_object_sha256,
    prior_chain_head: current.identity.chain_head,
    hot: receipt.restored_location,
    cold: receipt.source_location,
    state: "MATERIALIZED_VERIFIED",
    issued_at: receipt.recovered_at,
  });
  return expectedNextHead === receipt.chain_head ? null : "INVALID_COMMAND";
}
