import finaleProofLayers from "../../../../media-production/contracts/finale-proof-layers.json" with { type: "json" };
import initialCues from "../../../../media-production/contracts/initial-cues.json" with { type: "json" };
import type { DomainEventV1 } from "../schemas/forge";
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
