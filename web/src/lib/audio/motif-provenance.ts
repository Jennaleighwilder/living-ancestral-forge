import { roomMovementRegistry, type RoomMovementRegistry } from "./room-movement-registry";

export interface MotifResolution {
  readonly motifId: string;
  readonly treatment: "BIRTH_COMPLETE" | "SCAR_DETUNE_REMOVE_ONE" | "AUTHORED_REVERSE_FRAGMENT" | "COMMITTED_FULL_INTERVAL" | "LINEAGE_INHERITANCE_VARIANT" | "WITHHELD";
}

export function resolveCandidateMotif(input: Readonly<{
  eventType: string;
  status: "CANDIDATE" | "SCAR" | "GOLD";
}>): MotifResolution {
  if (input.eventType === "rollback.restored") {
    return { motifId: "restoration-fragment-v1", treatment: "AUTHORED_REVERSE_FRAGMENT" };
  }
  if (input.eventType === "lineage.edge_created" && input.status === "GOLD") {
    return { motifId: "gold-interval-v1", treatment: "COMMITTED_FULL_INTERVAL" };
  }
  if (input.eventType === "prior.verified_updated" && input.status === "GOLD") {
    return { motifId: "child-five-v1", treatment: "LINEAGE_INHERITANCE_VARIANT" };
  }
  if (input.eventType === "child.bred") {
    return { motifId: "child-five-v1", treatment: "BIRTH_COMPLETE" };
  }
  if (input.status === "SCAR") {
    return { motifId: "child-five-v1", treatment: "SCAR_DETUNE_REMOVE_ONE" };
  }
  return { motifId: "child-five-v1", treatment: "WITHHELD" };
}

export function validateMotifProvenance(registry: RoomMovementRegistry): Readonly<{
  ok: boolean;
  errors: readonly string[];
}> {
  const errors: string[] = [];
  const finale = registry.movements.find((movement) => movement.room_number === 7);
  if (!finale) return { ok: false, errors: ["finale movement is absent"] };
  for (const returning of finale.finale_returns) {
    const origin = registry.movements.find((movement) => movement.movement_id === returning.origin_movement_id);
    if (!origin) errors.push(`${returning.motif_id} has no origin movement`);
    else {
      if (!origin.motif_ids.includes(returning.motif_id)) errors.push(`${returning.motif_id} is absent from its origin`);
      if (returning.origin_event_types.some((eventType) => !origin.allowed_event_types.includes(eventType))) {
        errors.push(`${returning.motif_id} cites an event outside its origin`);
      }
    }
    if (returning.candidate_specific
      && (returning.identity_fields.length !== 2
        || returning.identity_fields[0] !== "event_id"
        || returning.identity_fields[1] !== "child_id")) {
      errors.push(`${returning.motif_id} lacks event and child identity`);
    }
  }
  return { ok: errors.length === 0, errors };
}

export interface SelectedScoreLayer {
  readonly proof: string;
  readonly orchestralLayerId: string;
  readonly released: boolean;
}

export function selectFinaleScoreLayers(
  proofs: Readonly<Record<"manifest" | "receipt_event_chain" | "source_closure" | "cue_closure" | "replay", boolean>>,
): readonly SelectedScoreLayer[] {
  const finale = roomMovementRegistry.movements[6];
  return finale.proof_layers.map((layer) => ({
    proof: layer.proof,
    orchestralLayerId: layer.orchestral_layer_id,
    released: proofs[layer.proof],
  }));
}
