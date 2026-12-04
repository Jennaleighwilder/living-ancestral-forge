import type { CreatureAnatomy, MutationFamily } from "./creature-registry";

export type CreatureStatus = "CANDIDATE" | "SCAR" | "GOLD";
export type AdmissionState = "NONE" | "PREPARED" | "COMMITTED_SCAR" | "COMMITTED_GOLD" | "ABORTED";

export interface CreatureProjection {
  readonly childId: string;
  readonly taskId: string;
  readonly mutationFamily: MutationFamily;
  readonly anatomy: CreatureAnatomy;
  readonly status: CreatureStatus;
  readonly statusShape: "open-pearl-ring" | "charcoal-notch" | "gold-thread-eye";
  readonly texture: "pearl-translucent" | "charcoal-violet" | "fine-gold-filament";
  readonly alive: true;
  readonly scarPermanent: boolean;
  readonly scarMechanism: "PUBLIC" | "HIDDEN" | "ADMISSION" | null;
  readonly goldFilament: boolean;
  readonly lineageConnected: boolean;
  readonly admission: AdmissionState;
  readonly archived: boolean;
  readonly lastEventId: string;
}

export interface BeetleProjection {
  readonly phase: "IDLE" | "INVENTORY" | "RESTORED" | "MISMATCH";
  readonly trialId: string | null;
  readonly childId: string | null;
  readonly beforeHash: string | null;
  readonly afterHash: string | null;
  readonly completionVerified: boolean;
}

export interface ScribeMothProjection {
  readonly lifecycle: "IDLE" | "PREPARED" | "COMMITTED" | "ABORTED";
  readonly position: "perch" | "archive-threshold" | "sealed-ledger" | "blackened-ledge";
  readonly childId: string | null;
  readonly receiptHash: string | null;
}

export interface WardenKeyProjection {
  readonly trialId: string;
  readonly childId: string;
  readonly available: boolean;
  readonly consumed: boolean;
  readonly accessCount: number;
}

export interface ThreadConnection {
  readonly childId: string;
  readonly parentIds: readonly string[];
  readonly edgeHash: string;
  readonly eventId: string;
}

export interface WorldProjection {
  readonly schema: "living_ancestral_forge_world_projection/v1";
  readonly runId: string;
  readonly eventCount: number;
  readonly headHash: string;
  readonly replayChecksum: string | null;
  readonly cabinet: "ASLEEP" | "AWAKE" | "SEALED";
  readonly creatures: Readonly<Record<string, CreatureProjection>>;
  readonly ranking: readonly string[];
  readonly beetles: BeetleProjection;
  readonly scribeMoth: ScribeMothProjection;
  readonly warden: Readonly<{ keys: Readonly<Record<string, WardenKeyProjection>> }>;
  readonly threadkeeper: Readonly<{ connections: readonly ThreadConnection[]; inheritedFamilies: readonly MutationFamily[] }>;
  readonly manifestSealed: boolean;
  readonly lastAccessibleSentence: string;
}

export function createWorldProjection(input: Readonly<{
  runId: string;
  replayChecksum?: string | null;
}>): WorldProjection {
  return {
    schema: "living_ancestral_forge_world_projection/v1",
    runId: input.runId,
    eventCount: 0,
    headHash: "0".repeat(64),
    replayChecksum: input.replayChecksum ?? null,
    cabinet: "ASLEEP",
    creatures: {},
    ranking: [],
    beetles: {
      phase: "IDLE",
      trialId: null,
      childId: null,
      beforeHash: null,
      afterHash: null,
      completionVerified: false,
    },
    scribeMoth: {
      lifecycle: "IDLE",
      position: "perch",
      childId: null,
      receiptHash: null,
    },
    warden: { keys: {} },
    threadkeeper: { connections: [], inheritedFamilies: [] },
    manifestSealed: false,
    lastAccessibleSentence: "The cabinet is asleep before the first verified event.",
  };
}
