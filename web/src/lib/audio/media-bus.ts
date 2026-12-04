import { resolveCandidateMotif } from "./motif-provenance";
import { movementForEvent, musicalFieldsForEvent } from "./room-movement-registry";
import { initialScoreState, type EventAccent, type ScoreState } from "./score-state";

export type MediaBus = ScoreState;

export interface EventAccentInput {
  readonly runId: string;
  readonly eventId: string;
  readonly eventType: string;
  readonly childId: string | null;
  readonly evidenceRef: string;
  readonly presentationTime: number;
  readonly payload: Readonly<Record<string, unknown>>;
}

export function createMediaBus(input: Readonly<{
  runId: string;
  worldChecksum: string;
  autoplayAllowed: boolean;
}>): MediaBus {
  return initialScoreState(input);
}

export function muteMediaBus(bus: MediaBus, muted: boolean): MediaBus {
  return { ...bus, muted };
}

export function denyAutoplay(bus: MediaBus): MediaBus {
  return { ...bus, autoplay: "DENIED" };
}

export function allowAutoplay(bus: MediaBus): MediaBus {
  return { ...bus, autoplay: "ALLOWED" };
}

export function bindMediaBusChecksum(bus: MediaBus, worldChecksum: string): MediaBus {
  return { ...bus, worldChecksum };
}

export function changeMediaBusRun(bus: MediaBus, runId: string, worldChecksum: string): MediaBus {
  return {
    ...initialScoreState({ runId, worldChecksum, autoplayAllowed: bus.autoplay === "ALLOWED" }),
    muted: bus.muted,
    cancelledTokens: [...bus.cancelledTokens, ...bus.accents.map((accent) => accent.token)],
  };
}

function candidateStatus(payload: Readonly<Record<string, unknown>>): "CANDIDATE" | "SCAR" | "GOLD" {
  const status = payload.status ?? payload.outcome_status;
  return status === "SCAR" || status === "GOLD" ? status : "CANDIDATE";
}

export function scheduleEventAccent(bus: MediaBus, input: EventAccentInput): MediaBus {
  if (input.runId !== bus.runId) throw new TypeError("audio event cannot cross run IDs");
  if (!/^sha256:[0-9a-f]{64}$/.test(input.eventId)) throw new TypeError("audio change requires an evidence event ID");
  if (!input.evidenceRef.trim()) throw new TypeError("audio change requires an evidence reference");
  if (!Number.isFinite(input.presentationTime) || input.presentationTime < 0) throw new TypeError("presentation time must be finite and nonnegative");
  const movement = movementForEvent(input.eventType);
  if (bus.muted || bus.autoplay === "DENIED") return { ...bus, movement };
  const motif = resolveCandidateMotif({ eventType: input.eventType, status: candidateStatus(input.payload) });
  const route = movement.accent_routes.find((candidate) => candidate.event_type === input.eventType) ?? null;
  const accent: EventAccent = {
    token: `${input.runId}:${input.eventId}:${input.presentationTime}`,
    runId: input.runId,
    eventId: input.eventId,
    eventType: input.eventType,
    childId: input.childId,
    evidenceRef: input.evidenceRef,
    movementId: movement.movement_id,
    motifId: motif.motifId,
    treatment: motif.treatment,
    assetId: route?.asset_id ?? null,
    assetKind: route?.asset_kind ?? null,
    presentationTime: input.presentationTime,
    musicalFields: musicalFieldsForEvent(input.eventType, input.payload),
  };
  if (bus.accents.some((candidate) => candidate.token === accent.token)) return { ...bus, movement };
  return { ...bus, movement, accents: [...bus.accents, accent] };
}
