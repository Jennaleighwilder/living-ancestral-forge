import { createHash } from "node:crypto";

import { z } from "zod";

import { canonicalIdentityRung } from "./canonical";

const MAX_BYTES = Number.MAX_SAFE_INTEGER;
const PRINTABLE_ASCII = /^[\x20-\x7e]+$/u;
const MEDIA_TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/u;

export const HelixDigestSchema = z.string().regex(/^sha256:[0-9a-f]{64}$/u);
export const HelixObjectKeySchema = z.string().regex(/^helix\/v1\/sha256\/[0-9a-f]{2}\/[0-9a-f]{64}$/u);
export const HelixByteCountSchema = z.number().int().nonnegative().max(MAX_BYTES);
export const HelixTimestampSchema = z.string().datetime({ offset: true });
export const HelixMediaTypeSchema = z.string().min(3).max(255).regex(MEDIA_TYPE);

export const HelixObjectRoleSchema = z.enum([
  "wren-gift",
  "engine",
  "verifier",
  "compiler",
  "evidence-bundle",
  "media-master",
  "media-stem",
  "source-capsule",
  "dataset",
  "receipt",
]);

export const HelixMaterializationStateSchema = z.enum([
  "REGISTERED",
  "REMOTE_ONLY",
  "MATERIALIZING",
  "MATERIALIZED_VERIFIED",
  "DEGRADED",
  "QUARANTINED",
  "RETIRED",
]);

export const HelixDepositMetadataSchema = z.object({
  object_sha256: HelixDigestSchema,
  byte_count: HelixByteCountSchema,
  media_type: HelixMediaTypeSchema,
  semantic_role: HelixObjectRoleSchema,
  run_id: HelixDigestSchema,
  generation: z.number().int().nonnegative().max(1_000_000),
  parent_object_sha256: HelixDigestSchema.nullable(),
}).strict();

export const HelixObjectIdentitySchema = z.object({
  schema: z.literal("helix.object/v1"),
  object_sha256: HelixDigestSchema,
  byte_count: HelixByteCountSchema,
  media_type: HelixMediaTypeSchema,
  semantic_role: HelixObjectRoleSchema,
  run_id: HelixDigestSchema,
  generation: z.number().int().nonnegative().max(1_000_000),
  parent_object_sha256: HelixDigestSchema.nullable(),
  state: HelixMaterializationStateSchema,
  chain_head: HelixDigestSchema,
  created_at: HelixTimestampSchema,
  updated_at: HelixTimestampSchema,
}).strict().superRefine((identity, context) => {
  if (Date.parse(identity.updated_at) < Date.parse(identity.created_at)) {
    context.addIssue({
      code: "custom",
      path: ["updated_at"],
      message: "Helix updated_at cannot precede created_at",
    });
  }
});

const LocationReceiptBaseSchema = z.object({
  schema: z.literal("helix.location/v1"),
  custodian: z.enum(["hot", "cold"]),
  provider: z.enum(["vercel-blob", "s3-compatible"]),
  object_key: HelixObjectKeySchema,
  payload_sha256: HelixDigestSchema,
  byte_count: HelixByteCountSchema,
  etag: z.string().min(1).max(256).regex(PRINTABLE_ASCII),
  version_id: z.string().min(1).max(512).regex(PRINTABLE_ASCII).nullable(),
  verified_at: HelixTimestampSchema,
}).strict();

export const HelixLocationReceiptSchema = LocationReceiptBaseSchema.superRefine((location, context) => {
  const expected = location.custodian === "hot" ? "vercel-blob" : "s3-compatible";
  if (location.provider !== expected) {
    context.addIssue({
      code: "custom",
      path: ["provider"],
      message: `${location.custodian} custody requires ${expected}`,
    });
  }
  if (location.object_key !== helixObjectKey(location.payload_sha256)) {
    context.addIssue({
      code: "custom",
      path: ["object_key"],
      message: "Helix object key must be derived from payload_sha256",
    });
  }
});

export const HelixIdentityRungSchema = z.object({
  schema: z.literal("helix.rung/v1"),
  object_sha256: HelixDigestSchema,
  byte_count: HelixByteCountSchema,
  media_type: HelixMediaTypeSchema,
  semantic_role: HelixObjectRoleSchema,
  run_id: HelixDigestSchema,
  generation: z.number().int().nonnegative().max(1_000_000),
  parent_object_sha256: HelixDigestSchema.nullable(),
  prior_chain_head: HelixDigestSchema,
  hot: HelixLocationReceiptSchema.nullable(),
  cold: HelixLocationReceiptSchema.nullable(),
  state: HelixMaterializationStateSchema,
  issued_at: HelixTimestampSchema,
}).strict().superRefine((rung, context) => {
  for (const key of ["hot", "cold"] as const) {
    const location = rung[key];
    if (location && (
      location.payload_sha256 !== rung.object_sha256
      || location.byte_count !== rung.byte_count
    )) {
      context.addIssue({
        code: "custom",
        path: [key],
        message: "Custody evidence must match the rung payload identity",
      });
    }
  }
  if (rung.state === "MATERIALIZED_VERIFIED" && (!rung.hot || !rung.cold)) {
    context.addIssue({
      code: "custom",
      path: ["state"],
      message: "MATERIALIZED_VERIFIED requires hot and cold custody evidence",
    });
  }
});

export const HelixTransitionReceiptSchema = z.object({
  schema: z.literal("helix.transition/v1"),
  receipt_id: HelixDigestSchema,
  object_sha256: HelixDigestSchema,
  prior_chain_head: HelixDigestSchema,
  chain_head: HelixDigestSchema,
  from_state: HelixMaterializationStateSchema,
  to_state: HelixMaterializationStateSchema,
  hot: HelixLocationReceiptSchema.nullable(),
  cold: HelixLocationReceiptSchema.nullable(),
  issued_at: HelixTimestampSchema,
}).strict().superRefine((transition, context) => {
  for (const key of ["hot", "cold"] as const) {
    const location = transition[key];
    if (location && location.payload_sha256 !== transition.object_sha256) {
      context.addIssue({
        code: "custom",
        path: [key],
        message: "Transition custody evidence must match object_sha256",
      });
    }
  }
  if (transition.to_state === "MATERIALIZED_VERIFIED" && (!transition.hot || !transition.cold)) {
    context.addIssue({
      code: "custom",
      path: ["to_state"],
      message: "Verified transitions require both custodians",
    });
  }
});

export const HelixRecoveryReceiptSchema = z.object({
  schema: z.literal("helix.recovery/v1"),
  receipt_id: HelixDigestSchema,
  object_sha256: HelixDigestSchema,
  prior_chain_head: HelixDigestSchema,
  chain_head: HelixDigestSchema,
  source: z.literal("cold"),
  restored: z.literal("hot"),
  source_location: HelixLocationReceiptSchema,
  restored_location: HelixLocationReceiptSchema,
  recovered_at: HelixTimestampSchema,
}).strict().superRefine((recovery, context) => {
  if (recovery.source_location.custodian !== "cold") {
    context.addIssue({ code: "custom", path: ["source_location"], message: "Recovery source must be cold custody" });
  }
  if (recovery.restored_location.custodian !== "hot") {
    context.addIssue({ code: "custom", path: ["restored_location"], message: "Recovery target must be hot custody" });
  }
  for (const key of ["source_location", "restored_location"] as const) {
    if (recovery[key].payload_sha256 !== recovery.object_sha256) {
      context.addIssue({ code: "custom", path: [key], message: "Recovery evidence must match object_sha256" });
    }
  }
});

export type HelixObjectRole = z.infer<typeof HelixObjectRoleSchema>;
export type HelixMaterializationState = z.infer<typeof HelixMaterializationStateSchema>;
export type HelixDepositMetadata = z.infer<typeof HelixDepositMetadataSchema>;
export type HelixObjectIdentity = z.infer<typeof HelixObjectIdentitySchema>;
export type HelixLocationReceipt = z.infer<typeof HelixLocationReceiptSchema>;
export type HelixIdentityRung = z.infer<typeof HelixIdentityRungSchema>;
export type HelixTransitionReceipt = z.infer<typeof HelixTransitionReceiptSchema>;
export type HelixRecoveryReceipt = z.infer<typeof HelixRecoveryReceiptSchema>;

export interface HelixDepositRequest {
  readonly bytes: Uint8Array;
  readonly metadata: HelixDepositMetadata;
}

export interface HelixDepositResult {
  readonly identity: HelixObjectIdentity;
  readonly transition: HelixTransitionReceipt;
}

export type HelixErrorCode =
  | "INVALID_DIGEST"
  | "INVALID_METADATA"
  | "OBJECT_CONFLICT"
  | "STALE_CHAIN_HEAD"
  | "ILLEGAL_TRANSITION"
  | "HOT_CUSTODY_FAILED"
  | "COLD_CUSTODY_FAILED"
  | "CUSTODY_UNVERIFIED"
  | "OBJECT_MISSING"
  | "OBJECT_CORRUPT"
  | "OBJECT_QUARANTINED"
  | "OBJECT_RETIRED"
  | "OBJECT_TOO_LARGE"
  | "IDENTITY_NOT_DURABLE"
  | "CONFIGURATION_MISSING"
  | "LOCAL_MATERIALIZATION_UNSAFE";

export class HelixError extends Error {
  constructor(
    readonly code: HelixErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "HelixError";
  }
}

export function helixObjectKey(digest: string): string {
  const parsed = HelixDigestSchema.parse(digest);
  const hex = parsed.slice("sha256:".length);
  return `helix/v1/sha256/${hex.slice(0, 2)}/${hex}`;
}

export function computeIdentityRungChainHead(input: HelixIdentityRung): string {
  const rung = HelixIdentityRungSchema.parse(input);
  const hex = createHash("sha256")
    .update(canonicalIdentityRung(rung), "utf8")
    .digest("hex");
  return `sha256:${hex}`;
}
