import type { RoomMovementV1 } from "./room-movement-registry";

export interface EventAccent {
  readonly token: string;
  readonly runId: string;
  readonly eventId: string;
  readonly eventType: string;
  readonly childId: string | null;
  readonly evidenceRef: string;
  readonly movementId: string;
  readonly motifId: string | null;
  readonly treatment: string | null;
  readonly assetId: string | null;
  readonly assetKind: "stem" | "one_shot" | null;
  readonly presentationTime: number;
  readonly musicalFields: Readonly<Record<string, unknown>>;
}

export interface ScoreState {
  readonly runId: string;
  readonly worldChecksum: string;
  readonly movement: RoomMovementV1 | null;
  readonly accents: readonly EventAccent[];
  readonly cancelledTokens: readonly string[];
  readonly muted: boolean;
  readonly autoplay: "ALLOWED" | "DENIED";
}

export function initialScoreState(input: Readonly<{
  runId: string;
  worldChecksum: string;
  autoplayAllowed: boolean;
}>): ScoreState {
  return {
    runId: input.runId,
    worldChecksum: input.worldChecksum,
    movement: null,
    accents: [],
    cancelledTokens: [],
    muted: false,
    autoplay: input.autoplayAllowed ? "ALLOWED" : "DENIED",
  };
}
