import { z } from "zod";

import {
  ConductorReceiptSchema,
  MurderRecoveryReceiptSchema,
  MurderRoomReceiptSchema,
  type MurderVerificationKey,
} from "./contracts";
import {
  expectedMurderSensoryAssets,
  type MurderCueState,
  type MurderSensoryAsset,
} from "../media/cue-registry";
import { canonicalReceiptBytes } from "./canonical-json";
import { verifyMurderReceipt } from "./verify-receipt";

const DigestSchema = z.string().regex(/^[0-9a-f]{64}$/);
const Sha256IdSchema = z.string().regex(/^sha256:[0-9a-f]{64}$/);
const AssetClaimSchema = z.strictObject({
  asset_id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/),
  sha256: DigestSchema,
});

const CueRequestSchema = z.strictObject({
  receipt: z.union([MurderRoomReceiptSchema, MurderRecoveryReceiptSchema, ConductorReceiptSchema]),
  source_event: z.strictObject({
    event_id: Sha256IdSchema,
    event_type: z.string().min(1).max(128),
  }),
  cue_state: z.enum(["ADMITTED", "SCAR", "LOCKJAW", "RECOVERY", "SILENCE", "DISCORD", "HARMONY"]),
  cue_id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/),
  audio_assets: z.array(AssetClaimSchema).max(32),
  video_assets: z.array(AssetClaimSchema).max(8),
});

export interface MurderCuePlan {
  readonly schema: "murder.cue-plan/v1";
  readonly session_id: string;
  readonly run_id: string;
  readonly authority_receipt_id: string;
  readonly event_id: string;
  readonly event_type: string;
  readonly room: number;
  readonly cue_state: MurderCueState;
  readonly cue_id: string;
  readonly audio_assets: readonly MurderSensoryAsset[];
  readonly video_assets: readonly MurderSensoryAsset[];
  readonly asset_manifest_sha256: string;
  readonly availability: "READY" | "MISSING_OPTIONAL";
  readonly missing_render: string | null;
  readonly presentation_only: true;
  readonly evidence_authority: false;
  readonly unlock_authority: false;
}

function arrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function hex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function receiptState(receipt: z.infer<typeof CueRequestSchema>["receipt"]): MurderCueState {
  if ("attempt" in receipt) {
    if (receipt.outcome === "ABORTED") throw new TypeError("ABORTED has no sensory cue in Murder v1");
    return receipt.outcome;
  }
  if ("recovery_pattern" in receipt) return "RECOVERY";
  return receipt.verdict;
}

function receiptRoom(receipt: z.infer<typeof CueRequestSchema>["receipt"]): number {
  return "room" in receipt ? receipt.room : 7;
}

function sourceBelongsToReceipt(
  receipt: z.infer<typeof CueRequestSchema>["receipt"],
  eventId: string,
): boolean {
  return "verified_event_ids" in receipt
    ? receipt.verified_event_ids.includes(eventId)
    : receipt.receipt_id === eventId;
}

function exactClaims(
  expected: readonly MurderSensoryAsset[],
  claims: readonly z.infer<typeof AssetClaimSchema>[],
  kind: "audio" | "video",
): readonly MurderSensoryAsset[] {
  const expectedKind = expected.filter((asset) => kind === "video" ? asset.kind === "film" : asset.kind !== "film");
  if (new Set(claims.map((claim) => claim.asset_id)).size !== claims.length) {
    throw new TypeError(`${kind} asset claims repeat an asset`);
  }
  if (claims.length !== expectedKind.length) {
    throw new TypeError(`${kind} asset selection does not match the admitted cue`);
  }
  return claims.map((claim) => {
    const asset = expectedKind.find((candidate) => candidate.asset_id === claim.asset_id);
    if (!asset) throw new TypeError(`${kind} asset ${claim.asset_id} is not admitted for this cue`);
    if (asset.sha256 !== claim.sha256) throw new TypeError(`${kind} asset hash does not match ${claim.asset_id}`);
    return asset;
  });
}

export async function resolveMurderCue(
  rawRequest: unknown,
  verificationKey: MurderVerificationKey,
): Promise<MurderCuePlan> {
  const request = CueRequestSchema.parse(rawRequest);
  if (!await verifyMurderReceipt(request.receipt, verificationKey)) {
    throw new TypeError("Murder authority receipt signature did not verify");
  }
  const state = receiptState(request.receipt);
  if (state !== request.cue_state) throw new TypeError(`receipt state ${state} cannot render ${request.cue_state}`);
  if (!sourceBelongsToReceipt(request.receipt, request.source_event.event_id)) {
    throw new TypeError("source event ID is not bound to the authority receipt");
  }
  const expected = expectedMurderSensoryAssets({
    room: receiptRoom(request.receipt),
    cueState: request.cue_state,
    cueId: request.cue_id,
    eventType: request.source_event.event_type,
  });
  const audioAssets = exactClaims(expected, request.audio_assets, "audio");
  const videoAssets = exactClaims(expected, request.video_assets, "video");
  const assetManifestSha256 = hex(await crypto.subtle.digest(
    "SHA-256",
    arrayBuffer(canonicalReceiptBytes({
      authority_receipt_id: request.receipt.receipt_id,
      event_id: request.source_event.event_id,
      event_type: request.source_event.event_type,
      cue_state: request.cue_state,
      cue_id: request.cue_id,
      audio_assets: audioAssets,
      video_assets: videoAssets,
    })),
  ));
  const ready = audioAssets.length + videoAssets.length > 0;
  return Object.freeze({
    schema: "murder.cue-plan/v1",
    session_id: request.receipt.session_id,
    run_id: request.receipt.run_id,
    authority_receipt_id: request.receipt.receipt_id,
    event_id: request.source_event.event_id,
    event_type: request.source_event.event_type,
    room: receiptRoom(request.receipt),
    cue_state: request.cue_state,
    cue_id: request.cue_id,
    audio_assets: audioAssets,
    video_assets: videoAssets,
    asset_manifest_sha256: assetManifestSha256,
    availability: ready ? "READY" : "MISSING_OPTIONAL",
    missing_render: ready ? null : `Optional ${request.cue_id} media is not installed; authority state is unchanged.`,
    presentation_only: true,
    evidence_authority: false,
    unlock_authority: false,
  });
}
