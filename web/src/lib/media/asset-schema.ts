import { z } from "zod";

import { CueMapV1Schema, type CueMapV1 } from "../schemas/forge";

export const MAX_MEDIA_BYTES = 8 * 1024 * 1024;

const Nonblank = z.string().trim().min(1);
const Slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const Sha256 = z.string().regex(/^[0-9a-f]{64}$/);
const EventId = z.string().regex(/^sha256:[0-9a-f]{64}$/);
const RelativePath = z.string().regex(/^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/);

export const WorldStateIdSchema = z.enum([
  "CABINET_ASLEEP",
  "SEED_ETCHED",
  "CABINET_AWAKE",
  "NURSERY_ACTIVE",
  "TWINS_MATCHED",
  "RANKING_VISIBLE",
  "PUBLIC_CHAMBER_ENTERED",
  "PUBLIC_CASE_ACTIVE",
  "PUBLIC_MARK_LIT",
  "PUBLIC_CASE_RECORDED",
  "SCAR_APPLIED",
  "SCAR_ARCHIVED",
  "HIDDEN_GATE_READY",
  "HIDDEN_KEY_CONSUMED",
  "HIDDEN_GATE_SPENT",
  "ROOM_DISPLACED",
  "RESTORATION_LOCKED",
  "ROOM_RESTORED",
  "ADMISSION_QUEUE",
  "RECEIPT_PREPARED",
  "PAGE_UNSEALED",
  "PAGE_BLACKENED",
  "ADMISSION_ABORTED",
  "RECEIPT_COMMITTED",
  "LINEAGE_ROOTED",
  "MANIFEST_SEALED",
  "FLORA_GERMINATED",
  "FLORA_FIELD",
  "GIFT_ASSEMBLING",
  "GIFT_VERIFIED",
  "PRIOR_INHERITED",
  "NURSERY_PRIOR_VISIBLE",
  "LAYER_WITHHELD",
  "LAYER_RELEASED",
]);

export const MotionPurposeSchema = z.enum([
  "nursery_waking",
  "twin_inspection",
  "public_approach",
  "case_pass",
  "scar",
  "hidden_key_burn",
  "rollback",
  "admission_prepared",
  "admission_aborted",
  "admission_committed_lineage",
  "flora_portable_gift",
  "inherited_memory",
]);

export const CaptureMethodSchema = z.enum([
  "photographed_practical",
  "authored_cut_paper",
]);

export const MediaActorSchema = z.enum([
  "cabinet",
  "candidate",
  "control-twins",
  "custodian-beetles",
  "scribe-moth",
  "hidden-gate-warden",
  "threadkeeper",
  "flora-field",
  "portable-gift",
]);

const StateTransitionSchema = z.object({
  beginning: WorldStateIdSchema,
  irreversible: WorldStateIdSchema,
  end: WorldStateIdSchema,
}).strict();

const SafeCutSchema = z.object({
  cut_id: Slug,
  frame: z.number().int().nonnegative(),
  state_id: WorldStateIdSchema,
}).strict();

const CaptureSchema = z.object({
  method: CaptureMethodSchema,
  camera: Nonblank,
  exposure: Nonblank,
  lighting: Nonblank,
}).strict();

const EvidenceContractSchema = z.object({
  evidence_view: Slug,
  evidence_refs: z.array(Nonblank).min(1),
}).strict();

export const MotionContractV1Schema = z.object({
  schema: z.literal("living_ancestral_forge_motion_contract/v1"),
  contract_id: Slug,
  purpose: MotionPurposeSchema,
  cue_map_version: z.literal(1),
  cue_id: Slug,
  event_type: Nonblank,
  actor: MediaActorSchema,
  states: StateTransitionSchema,
  frame_count: z.number().int().min(3),
  fps: z.number().positive().max(24),
  safe_cuts: z.array(SafeCutSchema).min(3),
  dope_sheet_path: RelativePath,
  capture: CaptureSchema,
  evidence_mapping: EvidenceContractSchema,
}).strict().superRefine((contract, context) => {
  const sorted = [...contract.safe_cuts].sort((left, right) => left.frame - right.frame);
  const first = sorted[0];
  const last = sorted.at(-1)!;
  if (first.frame !== 0 || first.state_id !== contract.states.beginning) {
    context.addIssue({ code: "custom", path: ["safe_cuts"], message: "first safe cut must match beginning state at frame 0" });
  }
  if (last.frame !== contract.frame_count - 1 || last.state_id !== contract.states.end) {
    context.addIssue({ code: "custom", path: ["safe_cuts"], message: "last safe cut must match end state at the final frame" });
  }
  if (!sorted.some((cut) => cut.state_id === contract.states.irreversible)) {
    context.addIssue({ code: "custom", path: ["safe_cuts"], message: "safe cuts must name the irreversible state" });
  }
  if (new Set(sorted.map((cut) => cut.cut_id)).size !== sorted.length) {
    context.addIssue({ code: "custom", path: ["safe_cuts"], message: "safe cut IDs must be unique" });
  }
  if (sorted.some((cut) => cut.frame >= contract.frame_count)) {
    context.addIssue({ code: "custom", path: ["safe_cuts"], message: "safe cut exceeds frame count" });
  }
  if (contract.purpose === "flora_portable_gift") {
    for (const required of ["germination", "full-field", "artifact-assembly", "completed-gift"]) {
      if (!sorted.some((cut) => cut.cut_id === required)) {
        context.addIssue({ code: "custom", path: ["safe_cuts"], message: `flora contract is missing ${required}` });
      }
    }
  }
});

export const MotionContractRegistryV1Schema = z.object({
  schema: z.literal("living_ancestral_forge_motion_registry/v1"),
  cue_map_version: z.literal(1),
  contracts: z.array(MotionContractV1Schema).length(12),
}).strict().superRefine((registry, context) => {
  for (const field of ["contract_id", "cue_id", "purpose"] as const) {
    const values = registry.contracts.map((contract) => contract[field]);
    if (new Set(values).size !== values.length) {
      context.addIssue({ code: "custom", path: ["contracts"], message: `${field} values must be unique` });
    }
  }
});

const SourceFrameSchema = z.object({
  frame: z.number().int().nonnegative(),
  path: RelativePath,
  sha256: Sha256,
}).strict();

export const MediaAssetV1Schema = z.object({
  kind: z.enum(["motion", "poster", "reduced_still", "proof_layer"]),
  path: RelativePath,
  sha256: Sha256,
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  byte_count: z.number().int().positive().max(MAX_MEDIA_BYTES),
  codec: z.enum(["webp-atlas", "png-atlas", "webp", "png", "h264", "vp9", "av1"]),
  represented_states: z.array(WorldStateIdSchema).min(1),
}).strict();

export const AssetReceiptV1Schema = z.object({
  schema: z.literal("living_ancestral_forge_asset_receipt/v1"),
  contract_id: Slug,
  cue_map_version: z.literal(1),
  cue_id: Slug,
  event_type: Nonblank,
  actor: MediaActorSchema,
  states: StateTransitionSchema,
  frame_count: z.number().int().min(3),
  fps: z.number().positive().max(24),
  safe_cuts: z.array(SafeCutSchema).min(3),
  dope_sheet: z.object({ path: RelativePath, sha256: Sha256 }).strict(),
  capture: CaptureSchema,
  source_frames: z.array(SourceFrameSchema).min(3),
  exports: z.array(MediaAssetV1Schema).min(1),
  licenses: z.array(z.object({
    asset: Nonblank,
    holder: Nonblank,
    terms: Nonblank,
  }).strict()).min(1),
  evidence_mapping: z.object({
    event_ids: z.array(EventId).min(1),
    evidence_refs: z.array(Nonblank).min(1),
  }).strict(),
}).strict().superRefine((receipt, context) => {
  if (new Set(receipt.source_frames.map((frame) => frame.frame)).size !== receipt.source_frames.length) {
    context.addIssue({ code: "custom", path: ["source_frames"], message: "source frame numbers must be unique" });
  }
  if (receipt.source_frames.some((frame) => frame.frame >= receipt.frame_count)) {
    context.addIssue({ code: "custom", path: ["source_frames"], message: "source frame exceeds frame count" });
  }
});

const DopeSheetReferenceV1Schema = z.object({
  reference_id: Slug,
  role: Slug,
  path: RelativePath,
  sha256: Sha256,
  status: z.literal("PREVISUAL_ONLY"),
  note: Nonblank,
}).strict();

const DopeSheetFrameActionV1Schema = z.object({
  frame: z.number().int().nonnegative(),
  event_phase: z.enum(["beginning", "transition", "irreversible", "end"]),
  state_id: WorldStateIdSchema,
  pose: Nonblank,
  action: Nonblank,
  safe_cut_id: Slug.optional(),
}).strict();

export const DopeSheetV1Schema = z.object({
  schema: z.literal("living_ancestral_forge_dope_sheet/v1"),
  production_status: z.enum(["AWAITING_PRACTICAL_CAPTURE", "AWAITING_SOURCE_FRAME_AUTHORING", "CAPTURED_PENDING_REVIEW", "ACCEPTED"]),
  contract_id: Slug,
  cue_id: Slug,
  event_type: Nonblank,
  actor: MediaActorSchema,
  frame_count: z.number().int().min(3),
  fps: z.number().positive().max(24),
  capture: CaptureSchema,
  safe_cuts: z.array(SafeCutSchema).min(3),
  source_frame_directory: RelativePath,
  references: z.array(DopeSheetReferenceV1Schema).min(1),
  identity_checklist: z.array(Nonblank).min(1),
  evidence_mapping: EvidenceContractSchema,
  frame_actions: z.array(DopeSheetFrameActionV1Schema).min(3),
}).strict().superRefine((sheet, context) => {
  const ordered = [...sheet.frame_actions].sort((left, right) => left.frame - right.frame);
  if (ordered.length !== sheet.frame_count
    || ordered.some((action, index) => action.frame !== index)) {
    context.addIssue({
      code: "custom",
      path: ["frame_actions"],
      message: "frame actions must cover every index from zero through frame_count - 1",
    });
  }
  if (ordered[0]?.event_phase !== "beginning" || ordered.at(-1)?.event_phase !== "end") {
    context.addIssue({ code: "custom", path: ["frame_actions"], message: "first and final frame phases must be beginning and end" });
  }
  for (const cut of sheet.safe_cuts) {
    const action = sheet.frame_actions.find((candidate) => candidate.frame === cut.frame);
    if (!action || action.safe_cut_id !== cut.cut_id || action.state_id !== cut.state_id) {
      context.addIssue({ code: "custom", path: ["safe_cuts"], message: `safe cut ${cut.cut_id} is not bound to its exact frame action` });
    }
  }
  const cutIds = new Set(sheet.safe_cuts.map((cut) => cut.cut_id));
  if (sheet.frame_actions.some((action) => action.safe_cut_id && !cutIds.has(action.safe_cut_id))) {
    context.addIssue({ code: "custom", path: ["frame_actions"], message: "frame action names an unregistered safe cut" });
  }
  if (sheet.frame_actions.filter((action) => action.event_phase === "irreversible").length !== 1) {
    context.addIssue({ code: "custom", path: ["frame_actions"], message: "dope sheet must name exactly one irreversible frame" });
  }
  const irreversible = sheet.frame_actions.find((action) => action.event_phase === "irreversible");
  if (!irreversible?.safe_cut_id) {
    context.addIssue({ code: "custom", path: ["frame_actions"], message: "irreversible phase must occur on a registered safe-cut frame" });
  }
  if (sheet.frame_actions.some((action) => action.safe_cut_id && action.event_phase === "transition")) {
    context.addIssue({ code: "custom", path: ["frame_actions"], message: "registered safe-cut frames cannot use the transition phase" });
  }
  if (new Set(sheet.references.map((reference) => reference.reference_id)).size !== sheet.references.length
    || new Set(sheet.references.map((reference) => reference.path)).size !== sheet.references.length) {
    context.addIssue({ code: "custom", path: ["references"], message: "previsual references must be unique" });
  }
  if (new Set(sheet.identity_checklist).size !== sheet.identity_checklist.length) {
    context.addIssue({ code: "custom", path: ["identity_checklist"], message: "identity checklist entries must be unique" });
  }
});

export const ArtworkSourceManifestV1Schema = z.object({
  schema: z.literal("living_ancestral_forge_artwork_source_manifest/v1"),
  manifest_id: Slug,
  approval: z.object({
    status: z.literal("APPROVED"),
    approved_by: Nonblank,
  }).strict(),
  sources: z.array(z.object({
    source_id: Slug,
    path: RelativePath,
    sha256: Sha256,
    transformation_notes: Nonblank,
  }).strict()).min(1),
}).strict();

const FinaleProofSchema = z.enum([
  "manifest",
  "receipt_event_chain",
  "source_closure",
  "cue_closure",
  "replay",
]);

export const FinaleProofLayerV1Schema = z.object({
  schema: z.literal("living_ancestral_forge_finale_proof_layer/v1"),
  layer_id: Slug,
  proof: FinaleProofSchema,
  flora_layer_id: Slug,
  orchestral_layer_id: Slug,
  withheld_state: z.literal("LAYER_WITHHELD"),
  released_state: z.literal("LAYER_RELEASED"),
  candidate_specific: z.boolean(),
  event_id: EventId.optional(),
  child_id: Nonblank.optional(),
}).strict().superRefine((layer, context) => {
  if (layer.candidate_specific && (!layer.event_id || !layer.child_id)) {
    context.addIssue({
      code: "custom",
      path: ["candidate_specific"],
      message: "candidate-specific layers require event_id and child_id",
    });
  }
  if (!layer.candidate_specific && (layer.event_id || layer.child_id)) {
    context.addIssue({
      code: "custom",
      path: ["candidate_specific"],
      message: "run-wide layers cannot carry candidate identity",
    });
  }
});

export const FinaleProofLayerRegistryV1Schema = z.object({
  schema: z.literal("living_ancestral_forge_finale_proof_registry/v1"),
  layers: z.array(FinaleProofLayerV1Schema).length(5),
}).strict().superRefine((registry, context) => {
  const expected = new Set(FinaleProofSchema.options);
  const actual = registry.layers.map((layer) => layer.proof);
  if (new Set(actual).size !== expected.size || actual.some((proof) => !expected.has(proof))) {
    context.addIssue({ code: "custom", path: ["layers"], message: "finale registry must cover each proof exactly once" });
  }
});

export interface MediaValidationResult {
  readonly ok: boolean;
  readonly errors: readonly string[];
}

function result(errors: string[]): MediaValidationResult {
  return { ok: errors.length === 0, errors };
}

export function validateMotionRegistry(rawRegistry: unknown, rawCueMap: unknown): MediaValidationResult {
  const registry = MotionContractRegistryV1Schema.safeParse(rawRegistry);
  if (!registry.success) return result(registry.error.issues.map((issue) => issue.message));
  const cueMap = CueMapV1Schema.safeParse(rawCueMap);
  if (!cueMap.success) return result(["Phase A cue map is invalid"]);
  const errors: string[] = [];
  if (registry.data.cue_map_version !== cueMap.data.cue_map_version) {
    errors.push("motion registry cue-map version does not match Phase A");
  }
  for (const contract of registry.data.contracts) {
    if (!(contract.event_type in cueMap.data.entries)) {
      errors.push(`event ${contract.event_type} is not registered by Phase A`);
    }
  }
  return result(errors);
}

export function validateAssetReceiptAgainstRegistry(
  receipt: z.infer<typeof AssetReceiptV1Schema>,
  rawRegistry: unknown,
): MediaValidationResult {
  const registry = MotionContractRegistryV1Schema.safeParse(rawRegistry);
  if (!registry.success) return result(["motion registry is invalid"]);
  const contract = registry.data.contracts.find((candidate) => candidate.cue_id === receipt.cue_id);
  if (!contract) return result([`cue ${receipt.cue_id} is not registered`]);
  const errors: string[] = [];
  for (const [field, expected, actual] of [
    ["contract", contract.contract_id, receipt.contract_id],
    ["event", contract.event_type, receipt.event_type],
    ["actor", contract.actor, receipt.actor],
  ] as const) {
    if (expected !== actual) errors.push(`${field} identity does not match cue ${receipt.cue_id}`);
  }
  if (JSON.stringify(contract.states) !== JSON.stringify(receipt.states)) {
    errors.push(`state transition does not match cue ${receipt.cue_id}`);
  }
  for (const asset of receipt.exports) {
    const expectedMotionStates = [contract.states.beginning, contract.states.irreversible, contract.states.end];
    if (asset.kind === "motion" && JSON.stringify(asset.represented_states) !== JSON.stringify(expectedMotionStates)) {
      errors.push(
        `motion export ${asset.path} does not represent ${expectedMotionStates.join(" → ")}`,
      );
    } else if ((asset.kind === "poster" || asset.kind === "reduced_still")
      && asset.represented_states.some((state) => !contract.safe_cuts.some((cut) => cut.state_id === state))) {
      errors.push(`still export ${asset.path} represents a state outside the registered safe cuts`);
    } else if (asset.kind === "proof_layer" && !asset.represented_states.includes("LAYER_RELEASED")) {
      errors.push(`proof-layer export ${asset.path} does not represent LAYER_RELEASED`);
    }
  }
  return result(errors);
}

export function validateDopeSheetAgainstRegistry(
  rawSheet: unknown,
  rawRegistry: unknown,
): MediaValidationResult {
  const sheet = DopeSheetV1Schema.safeParse(rawSheet);
  if (!sheet.success) return result(sheet.error.issues.map((issue) => issue.message));
  const registry = MotionContractRegistryV1Schema.safeParse(rawRegistry);
  if (!registry.success) return result(["motion registry is invalid"]);
  const contract = registry.data.contracts.find((candidate) => candidate.cue_id === sheet.data.cue_id);
  if (!contract) return result([`cue ${sheet.data.cue_id} is not registered`]);
  const errors: string[] = [];
  for (const [field, expected, actual] of [
    ["contract", contract.contract_id, sheet.data.contract_id],
    ["event", contract.event_type, sheet.data.event_type],
    ["actor", contract.actor, sheet.data.actor],
  ] as const) {
    if (expected !== actual) errors.push(`${field} identity does not match cue ${sheet.data.cue_id}`);
  }
  if (sheet.data.frame_count !== contract.frame_count) errors.push("frame count does not match the motion contract");
  if (sheet.data.fps !== contract.fps) errors.push("frame rate does not match the motion contract");
  if (JSON.stringify(sheet.data.capture) !== JSON.stringify(contract.capture)) errors.push("capture declaration does not match the motion contract");
  if (JSON.stringify(sheet.data.safe_cuts) !== JSON.stringify(contract.safe_cuts)) errors.push("safe cuts do not match the motion contract");
  if (JSON.stringify(sheet.data.evidence_mapping) !== JSON.stringify(contract.evidence_mapping)) errors.push("evidence mapping does not match the motion contract");
  return result(errors);
}

export type MotionContractV1 = z.infer<typeof MotionContractV1Schema>;
export type AssetReceiptV1 = z.infer<typeof AssetReceiptV1Schema>;
export type DopeSheetV1 = z.infer<typeof DopeSheetV1Schema>;
export type ArtworkSourceManifestV1 = z.infer<typeof ArtworkSourceManifestV1Schema>;
export type FinaleProofLayerV1 = z.infer<typeof FinaleProofLayerV1Schema>;
export type MediaAssetV1 = z.infer<typeof MediaAssetV1Schema>;
export type PhaseACueMap = CueMapV1;
