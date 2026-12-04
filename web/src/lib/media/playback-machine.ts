import { FINAL_PROOFS, initialMediaCueRegistry, mediaCueForEvent, type FinalProof } from "./cue-registry";
import type { FinaleProofLayerV1, MotionContractV1 } from "./asset-schema";

export type PlaybackMode = "FULL" | "SKIPPED" | "REDUCED" | "FAILED";
export type PlaybackDirection = "FORWARD" | "FORWARD_AUTHORED_RESTORATION";

export interface CandidateCueIdentity {
  readonly childId: string;
  readonly eventId: string;
  readonly status: "CANDIDATE" | "SCAR" | "GOLD";
}

export type FinalProofSelection = Readonly<Record<FinalProof, boolean>>;

export interface FinaleLayerSelection extends FinaleProofLayerV1 {
  readonly released: boolean;
}

export interface PlaybackState {
  readonly runId: string;
  readonly token: string | null;
  readonly phase: "IDLE" | "PLAYING" | "LANDED";
  readonly cue: MotionContractV1 | null;
  readonly roomUnlocked: boolean;
  readonly selectedEventId: string | null;
  readonly selectedChildId: string | null;
  readonly authoritativeState: string | null;
  readonly playbackMode: PlaybackMode;
  readonly playbackDirection: PlaybackDirection;
  readonly allowsArbitraryReverse: false;
  readonly history: readonly string[];
  readonly failureReason: string | null;
  readonly finaleLayers: readonly FinaleLayerSelection[];
  readonly completedBloom: boolean;
  readonly selectedCandidate: CandidateCueIdentity | null;
  readonly returningCandidates: readonly CandidateCueIdentity[];
}

export interface BeginCueInput {
  readonly token: string;
  readonly runId: string;
  readonly eventId: string;
  readonly eventType: string;
  readonly childId: string | null;
  readonly cueId: string;
  readonly eventChainVerified: boolean;
  readonly finalProofs?: FinalProofSelection;
  readonly selectedCandidate?: CandidateCueIdentity;
  readonly returningCandidates?: readonly CandidateCueIdentity[];
}

export interface CueCallback {
  readonly token: string;
  readonly runId: string;
}

export function createPlaybackState(runId: string): PlaybackState {
  return {
    runId,
    token: null,
    phase: "IDLE",
    cue: null,
    roomUnlocked: false,
    selectedEventId: null,
    selectedChildId: null,
    authoritativeState: null,
    playbackMode: "FULL",
    playbackDirection: "FORWARD",
    allowsArbitraryReverse: false,
    history: [],
    failureReason: null,
    finaleLayers: [],
    completedBloom: false,
    selectedCandidate: null,
    returningCandidates: [],
  };
}

function selectFinaleLayers(proofs: FinalProofSelection | undefined): readonly FinaleLayerSelection[] {
  if (!proofs) return [];
  return initialMediaCueRegistry.finaleLayers.map((layer) => ({
    ...layer,
    released: proofs[layer.proof as FinalProof] === true,
  }));
}

function finaleComplete(layers: readonly FinaleLayerSelection[]): boolean {
  return layers.length === FINAL_PROOFS.length && layers.every((layer) => layer.released);
}

export function beginCue(state: PlaybackState, input: BeginCueInput): PlaybackState {
  if (state.runId !== input.runId) throw new TypeError("cue cannot cross run IDs");
  if (!input.eventChainVerified) throw new TypeError("cue requires a chain-verified event");
  const cue = mediaCueForEvent(input.eventType, input.cueId);
  const isFinale = cue.purpose === "flora_portable_gift";
  if (isFinale && !input.finalProofs) throw new TypeError("finale cue requires all machine proof selectors");
  if (input.selectedCandidate && input.childId !== input.selectedCandidate.childId) {
    throw new TypeError("selected candidate identity does not match the cue child");
  }
  const finaleLayers = selectFinaleLayers(input.finalProofs);
  return {
    ...state,
    token: input.token,
    phase: "PLAYING",
    cue,
    roomUnlocked: true,
    selectedEventId: input.eventId,
    selectedChildId: input.childId,
    authoritativeState: cue.states.beginning,
    playbackMode: "FULL",
    playbackDirection: cue.purpose === "rollback" ? "FORWARD_AUTHORED_RESTORATION" : "FORWARD",
    history: ["terminal-event", "proof-selector", "room-unlocked", "cue-started"],
    failureReason: null,
    finaleLayers,
    completedBloom: false,
    selectedCandidate: input.selectedCandidate ?? null,
    returningCandidates: input.returningCandidates ?? [],
  };
}

function land(
  state: PlaybackState,
  callback: CueCallback,
  mode: PlaybackMode,
  historyStep: string,
  reason: string | null = null,
): PlaybackState {
  if (state.runId !== callback.runId || state.token !== callback.token || state.phase !== "PLAYING" || !state.cue) {
    return state;
  }
  const isFinale = state.cue.purpose === "flora_portable_gift";
  const completedBloom = isFinale ? finaleComplete(state.finaleLayers) : false;
  return {
    ...state,
    phase: "LANDED",
    authoritativeState: isFinale && !completedBloom ? state.cue.states.beginning : state.cue.states.end,
    playbackMode: mode,
    history: [...state.history, historyStep, "registered-end-state", "next-room-focus"],
    failureReason: reason,
    completedBloom,
  };
}

export function completeCue(state: PlaybackState, callback: CueCallback): PlaybackState {
  return land(state, callback, "FULL", "cue-completed");
}

export function skipCue(state: PlaybackState, callback: CueCallback): PlaybackState {
  return land(state, callback, "SKIPPED", "cue-skipped");
}

export function reduceCue(state: PlaybackState, callback: CueCallback): PlaybackState {
  return land(state, callback, "REDUCED", "cue-reduced-to-authored-stills");
}

export function failCue(state: PlaybackState, callback: CueCallback & { readonly reason: string }): PlaybackState {
  return land(state, callback, "FAILED", "cue-failed", callback.reason);
}
