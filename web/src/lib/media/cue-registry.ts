import finaleProofLayers from "../../../../media-production/contracts/finale-proof-layers.json" with { type: "json" };
import initialCues from "../../../../media-production/contracts/initial-cues.json" with { type: "json" };
import type { DomainEventV1 } from "../schemas/forge";
import { roomMovementRegistry } from "../audio/room-movement-registry";
import {
  FinaleProofLayerRegistryV1Schema,
  MotionContractRegistryV1Schema,
  type FinaleProofLayerV1,
  type MotionContractV1,
} from "./asset-schema";

export const FINAL_PROOFS = [
  "manifest",
  "receipt_event_chain",
  "source_closure",
  "cue_closure",
  "replay",
] as const;

export const MURDER_CUE_IDS_BY_STATE = {
  ADMITTED: "murder-room-admitted",
  SCAR: "murder-scar",
  LOCKJAW: "murder-lockjaw",
  RECOVERY: "murder-recovery",
  SILENCE: "murder-silence",
  DISCORD: "murder-discord",
  HARMONY: "murder-harmony",
} as const;

export type MurderCueState = keyof typeof MURDER_CUE_IDS_BY_STATE;

export interface MurderSensoryAsset {
  readonly asset_id: string;
  readonly kind: "master" | "stem" | "one_shot" | "film";
  readonly path: string;
  readonly sha256: string;
  readonly poster_path?: string;
  readonly poster_sha256?: string;
}

const EXACT_FILMS_BY_CUE: Readonly<Record<string, MurderSensoryAsset>> = {
  "cabinet-wakes": {
    asset_id: "cabinet-wakes-hero-film",
    kind: "film",
    path: "web/public/media/cabinet-wakes/hero-awakening-three-eye-v1.mp4",
    sha256: "267b0df95e4a76ae7763c350d29dbc89a244411cdae224c0892fb77304733d64",
    poster_path: "web/public/media/cabinet-wakes/hero-awakening-three-eye-poster-v1.webp",
    poster_sha256: "da55e47714c28a3470ddab6a1d036bd90e00c83846b96789e18c6cb098c09a19",
  },
  "twin-inspection": {
    asset_id: "twin-inspection-hero-film",
    kind: "film",
    path: "web/public/media/twin-inspection/hero-twin-inspection-v1.mp4",
    sha256: "b8e8f111a03844462a065c4f172917aa8ffaa360a305ac11b9669707edb65167",
    poster_path: "web/public/media/twin-inspection/hero-twin-inspection-poster-v1.webp",
    poster_sha256: "e898a756d2a8261294ded62e83cc7501a3f5a22ceb0323cc3d38009d3ea7e44e",
  },
};

export function murderSensoryInventory(input: Readonly<{
  room: number;
  cueState: MurderCueState;
  cueId: string;
}>): readonly MurderSensoryAsset[] {
  if (input.cueState !== "ADMITTED") {
    if (input.cueId !== MURDER_CUE_IDS_BY_STATE[input.cueState]) {
      throw new TypeError(`${input.cueState} requires cue ${MURDER_CUE_IDS_BY_STATE[input.cueState]}`);
    }
    return [];
  }
  const movement = roomMovementRegistry.movements.find((candidate) => candidate.room_number === input.room);
  if (!movement) throw new TypeError(`Murder room ${input.room} has no score movement`);
  if (!movement.allowed_cue_ids.includes(input.cueId)) {
    throw new TypeError(`cue ${input.cueId} is not admitted for Murder room ${input.room}`);
  }
  const audio: MurderSensoryAsset[] = [
    ...(movement.master_asset ? [{ ...movement.master_asset, kind: "master" as const }] : []),
    ...(movement.stem_assets ?? []).map((asset) => ({ ...asset, kind: "stem" as const })),
    ...(movement.one_shot_assets ?? []).map((asset) => ({ ...asset, kind: "one_shot" as const })),
  ];
  const film = EXACT_FILMS_BY_CUE[input.cueId];
  return film ? [...audio, film] : audio;
}

export function expectedMurderSensoryAssets(input: Readonly<{
  room: number;
  cueState: MurderCueState;
  cueId: string;
  eventType: string;
}>): readonly MurderSensoryAsset[] {
  const inventory = murderSensoryInventory(input);
  if (input.cueState !== "ADMITTED") return [];
  const movement = roomMovementRegistry.movements.find((candidate) => candidate.room_number === input.room)!;
  if (!movement.allowed_event_types.includes(input.eventType)) {
    throw new TypeError(`event ${input.eventType} is not admitted for Murder room ${input.room}`);
  }
  const selected = new Set<string>();
  if (movement.asset_status === "APPROVED_MASTER" && movement.master_asset) {
    selected.add(movement.master_asset.asset_id);
  }
  const route = movement.accent_routes.find((candidate) => candidate.event_type === input.eventType);
  if (route) selected.add(route.asset_id);
  const film = EXACT_FILMS_BY_CUE[input.cueId];
  if (film) selected.add(film.asset_id);
  return inventory.filter((asset) => selected.has(asset.asset_id));
}

export type FinalProof = (typeof FINAL_PROOFS)[number];

export interface MediaCueRegistry {
  readonly cueMapVersion: 1;
  readonly contracts: readonly MotionContractV1[];
  readonly byCueId: Readonly<Record<string, MotionContractV1>>;
  readonly finaleLayers: readonly FinaleProofLayerV1[];
}

const contracts = MotionContractRegistryV1Schema.parse(initialCues);
const finale = FinaleProofLayerRegistryV1Schema.parse(finaleProofLayers);

export const initialMediaCueRegistry: MediaCueRegistry = {
  cueMapVersion: 1,
  contracts: contracts.contracts,
  byCueId: Object.fromEntries(contracts.contracts.map((contract) => [contract.cue_id, contract])),
  finaleLayers: finale.layers,
};

export function mediaCueForEvent(eventType: string, cueId?: string): MotionContractV1 {
  const cue = cueId
    ? initialMediaCueRegistry.byCueId[cueId]
    : initialMediaCueRegistry.contracts.find((contract) => contract.event_type === eventType);
  if (!cue) throw new TypeError(`cue ${cueId ?? eventType} is not registered`);
  if (cue.event_type !== eventType) {
    throw new TypeError(`cue ${cue.cue_id} event type ${cue.event_type} does not match ${eventType}`);
  }
  return cue;
}

const SHELL_EVENT_PRIORITY: Readonly<Record<number, readonly string[]>> = {
  1: ["run.opened", "task.declared"],
  2: ["children.ranked"],
  3: ["public.case_failed", "public.case_passed"],
  4: ["hidden.access_consumed"],
  5: ["rollback.restored"],
  6: ["lineage.edge_created", "admission.aborted", "admission.prepared"],
  7: ["manifest.sealed"],
};

export function terminalCueEventForShell(
  events: readonly DomainEventV1[],
  shell: number,
): { readonly event: DomainEventV1; readonly cue: MotionContractV1 | null } | null {
  for (const eventType of SHELL_EVENT_PRIORITY[shell] ?? []) {
    const event = [...events].reverse().find((candidate) => candidate.event_type === eventType);
    if (!event) continue;
    const cue = initialMediaCueRegistry.contracts.find((candidate) => candidate.event_type === event.event_type) ?? null;
    return { event, cue };
  }
  return null;
}
