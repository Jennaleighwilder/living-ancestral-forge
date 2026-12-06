import scoreData from "../../../../media-production/audio/seven-room-score.json" with { type: "json" };

export const HIDDEN_MUSICAL_CONTROL_FIELDS = [
  "fixture_pack_id",
  "heldout_commitment_sha256",
  "access_count",
  "passed_count",
  "total",
  "status",
  "reason",
] as const;

export interface SongBriefV1 {
  readonly research_action: string;
  readonly emotional_turn: string;
  readonly lyric_imagery: readonly string[];
  readonly evidence_permitted: readonly string[];
  readonly withheld_claims: readonly string[];
  readonly inherited_motifs: readonly string[];
  readonly stem_deliverables: readonly string[];
  readonly handoff: string;
}

export interface FinaleReturnV1 {
  readonly motif_id: string;
  readonly origin_movement_id: string;
  readonly origin_event_types: readonly string[];
  readonly candidate_specific: boolean;
  readonly identity_fields: readonly ("event_id" | "child_id")[];
}

export interface ProofScoreLayerV1 {
  readonly proof: "manifest" | "receipt_event_chain" | "source_closure" | "cue_closure" | "replay";
  readonly orchestral_layer_id: string;
}

export interface AudioAssetV1 {
  readonly asset_id: string;
  readonly path: string;
  readonly sha256: string;
}

export interface AccentRouteV1 {
  readonly event_type: string;
  readonly asset_id: string;
  readonly asset_kind: "stem" | "one_shot";
}

export interface RoomMovementV1 {
  readonly movement_id: string;
  readonly room_number: number;
  readonly room_name: string;
  readonly research_verb: string;
  readonly allowed_event_types: readonly string[];
  readonly allowed_cue_ids: readonly string[];
  readonly motif_ids: readonly string[];
  readonly entry_condition: string;
  readonly exit_condition: string;
  readonly muted_fallback: string;
  readonly evidence_refs: readonly string[];
  readonly asset_status: "TIMING_ONLY" | "APPROVED_MASTER";
  readonly timing_watermark: string;
  readonly stems: readonly string[];
  readonly one_shots: readonly string[];
  readonly accent_routes: readonly AccentRouteV1[];
  readonly master_asset?: AudioAssetV1;
  readonly stem_assets?: readonly AudioAssetV1[];
  readonly one_shot_assets?: readonly AudioAssetV1[];
  readonly song_brief: SongBriefV1;
  readonly finale_returns: readonly FinaleReturnV1[];
  readonly proof_layers: readonly ProofScoreLayerV1[];
}

export interface RoomMovementRegistry {
  readonly schema: "living_ancestral_forge_score_registry/v1";
  readonly title: string;
  readonly tempo_bpm: number;
  readonly meter: string;
  readonly launch_audio_status: "AWAITING_APPROVED_MASTERS" | "APPROVED";
  readonly movements: readonly RoomMovementV1[];
}

export const roomMovementRegistry = scoreData as RoomMovementRegistry;

if (roomMovementRegistry.movements.length !== 7
  || new Set(roomMovementRegistry.movements.map((movement) => movement.room_number)).size !== 7
  || new Set(roomMovementRegistry.movements.map((movement) => movement.movement_id)).size !== 7) {
  throw new TypeError("score registry must contain seven unique room movements");
}

export function movementForEvent(eventType: string): RoomMovementV1 {
  const movement = roomMovementRegistry.movements.find((candidate) => candidate.allowed_event_types.includes(eventType));
  if (!movement) throw new TypeError(`event ${eventType} has no score movement`);
  return movement;
}

export function musicalFieldsForEvent(
  eventType: string,
  payload: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> {
  if (!eventType.startsWith("hidden.")) return { ...payload };
  return Object.fromEntries(HIDDEN_MUSICAL_CONTROL_FIELDS.flatMap((field) =>
    payload[field] === undefined ? [] : [[field, payload[field]]],
  ));
}
