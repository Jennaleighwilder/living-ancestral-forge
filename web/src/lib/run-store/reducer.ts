import {
  DomainEventV1Schema,
  RunBundleV1Schema,
  type DomainEventV1,
  type RunBundleV1,
  type RunLifecycle,
} from "../schemas/forge";
import { canonicalJson, verifyNextEvent } from "./verify-event";

export type FieldBookTab = "Room" | "Trace" | "Evidence" | "Experiments" | "Specimen";

export interface RunSelection {
  readonly tab: FieldBookTab;
  readonly eventId: string | null;
  readonly creatureId: string | null;
  readonly shell: number | null;
  readonly causalFocus: string | null;
  readonly claimId: string | null;
}

export interface VerifiedRunState {
  readonly runId: string;
  readonly cueMapVersion: number;
  readonly lifecycle: RunLifecycle;
  readonly events: readonly DomainEventV1[];
  readonly headHash: string;
  readonly rejectionReason: string | null;
  readonly bundle: RunBundleV1 | null;
  readonly selection: RunSelection;
  readonly selectionNotice: string | null;
  readonly presentation: Readonly<{
    paused: boolean;
    cursor: number;
  }>;
}

export interface SealVerification {
  readonly valid: boolean;
  readonly bundle: unknown;
  readonly reason?: string | null;
}

const GENESIS_HASH = "0".repeat(64);

function payloadString(event: DomainEventV1, key: string): string | null {
  const payload = event.payload as Record<string, unknown>;
  return typeof payload[key] === "string" ? payload[key] : null;
}

function inferredCreature(event: DomainEventV1): string | null {
  return payloadString(event, "child_id");
}

export function createVerifiedRunState(input: {
  readonly runId: string;
  readonly cueMapVersion: number;
}): VerifiedRunState {
  return {
    runId: input.runId,
    cueMapVersion: input.cueMapVersion,
    lifecycle: "RECEIVED",
    events: [],
    headHash: GENESIS_HASH,
    rejectionReason: null,
    bundle: null,
    selection: {
      tab: "Room",
      eventId: null,
      creatureId: null,
      shell: null,
      causalFocus: null,
      claimId: null,
    },
    selectionNotice: null,
    presentation: { paused: false, cursor: 0 },
  };
}

export function rejectRun(state: VerifiedRunState, reason: string): VerifiedRunState {
  if (state.lifecycle === "REJECTED") {
    return state;
  }
  return {
    ...state,
    lifecycle: "REJECTED",
    rejectionReason: reason,
  };
}

export async function acceptEvent(state: VerifiedRunState, rawEvent: unknown): Promise<VerifiedRunState> {
  if (state.lifecycle === "REJECTED" || state.lifecycle === "SEALED") {
    return state;
  }
  const parsed = DomainEventV1Schema.safeParse(rawEvent);
  if (!parsed.success) {
    return rejectRun(state, "event failed the Phase A schema");
  }
  const candidate = parsed.data;
  if (candidate.seq < state.events.length) {
    const existing = state.events[candidate.seq];
    if (existing && canonicalJson(existing) === canonicalJson(candidate)) {
      return state;
    }
    return rejectRun(state, `event fork at sequence ${candidate.seq}`);
  }
  const verification = await verifyNextEvent({
    event: candidate,
    expectedRunId: state.runId,
    expectedSeq: state.events.length,
    expectedPrevHash: state.headHash,
    seenEventIds: new Set(state.events.map((event) => event.event_id)),
    cueMapVersion: state.cueMapVersion,
  });
  if (!verification.ok) {
    return rejectRun(state, verification.reason);
  }
  const event = verification.event;
  const followsHead = !state.presentation.paused
    && state.presentation.cursor === state.events.length;
  return {
    ...state,
    lifecycle: "CHAIN_VERIFIED_PROVISIONAL",
    events: [...state.events, event],
    headHash: event.event_hash,
    selection: {
      ...state.selection,
      eventId: followsHead ? event.event_id : state.selection.eventId,
      creatureId: inferredCreature(event) ?? state.selection.creatureId,
    },
    selectionNotice: null,
    presentation: {
      ...state.presentation,
      cursor: followsHead ? state.events.length + 1 : state.presentation.cursor,
    },
  };
}

export function sealRun(state: VerifiedRunState, verification: SealVerification): VerifiedRunState {
  if (state.lifecycle === "REJECTED" || state.lifecycle === "SEALED") {
    return state;
  }
  if (!verification.valid) {
    return rejectRun(state, verification.reason ?? "the final bundle verifier rejected the run");
  }
  const parsed = RunBundleV1Schema.safeParse(verification.bundle);
  if (!parsed.success) {
    return rejectRun(state, "the final bundle failed the Phase A schema");
  }
  const bundle = parsed.data;
  const last = state.events.at(-1);
  if (!last || last.event_type !== "manifest.sealed") {
    return rejectRun(state, "the verified event prefix has no terminal manifest seal");
  }
  if (bundle.run_id !== state.runId || bundle.event_chain_head !== state.headHash) {
    return rejectRun(state, "the final bundle does not close the verified event chain");
  }
  const manifestHash = payloadString(last, "manifest_sha256");
  const manifestFile = bundle.files.find((file) => file.path === "v1/manifest.json");
  if (!manifestHash || manifestFile?.sha256 !== manifestHash) {
    return rejectRun(state, "the terminal event does not bind the shipped manifest");
  }
  return {
    ...state,
    lifecycle: "SEALED",
    bundle,
    rejectionReason: null,
  };
}

export function changeTab(state: VerifiedRunState, tab: FieldBookTab): VerifiedRunState {
  return { ...state, selection: { ...state.selection, tab } };
}

export function setPresentationPaused(
  state: VerifiedRunState,
  paused: boolean,
): VerifiedRunState {
  return { ...state, presentation: { ...state.presentation, paused } };
}

export function setPresentationCursor(
  state: VerifiedRunState,
  requestedCursor: number,
): VerifiedRunState {
  const cursor = Math.max(0, Math.min(Math.trunc(requestedCursor), state.events.length));
  const event = cursor > 0 ? state.events[cursor - 1] : null;
  return {
    ...state,
    presentation: { ...state.presentation, cursor },
    selection: {
      ...state.selection,
      eventId: event?.event_id ?? null,
      creatureId: event ? inferredCreature(event) ?? state.selection.creatureId : state.selection.creatureId,
    },
  };
}

export interface RequestedSelection {
  readonly eventId?: string | null;
  readonly creatureId?: string | null;
  readonly shell?: number | null;
  readonly causalFocus?: string | null;
  readonly claimId?: string | null;
}

export function resolveRequestedSelection(
  state: VerifiedRunState,
  request: RequestedSelection,
): VerifiedRunState {
  const inspectionRequested = request.eventId !== null && request.eventId !== undefined
    || request.creatureId !== null && request.creatureId !== undefined
    || request.shell !== null && request.shell !== undefined
    || request.causalFocus !== null && request.causalFocus !== undefined
    || request.claimId !== null && request.claimId !== undefined;
  const currentEvent = state.selection.eventId
    ? state.events.find((event) => event.event_id === state.selection.eventId)
    : undefined;
  const requestedEvent = request.eventId
    ? state.events.find((event) => event.event_id === request.eventId)
    : undefined;
  const fallback = state.events.at(-1);
  const selectedEvent = request.eventId
    ? requestedEvent ?? fallback
    : currentEvent ?? fallback;
  const selectedIndex = selectedEvent
    ? state.events.findIndex((event) => event.event_id === selectedEvent.event_id)
    : -1;
  const knownCreatures = new Set(
    state.events.map(inferredCreature).filter((value): value is string => value !== null),
  );
  const creatureId = request.creatureId && knownCreatures.has(request.creatureId)
    ? request.creatureId
    : selectedEvent ? inferredCreature(selectedEvent) ?? state.selection.creatureId : state.selection.creatureId;
  const notices = [];
  if (request.eventId && !requestedEvent) {
    notices.push(`Requested event ${request.eventId} is not in the verified run; showing the nearest verified state.`);
  }
  if (request.creatureId && !knownCreatures.has(request.creatureId)) {
    notices.push(`Requested creature ${request.creatureId} is not in the verified run.`);
  }
  return {
    ...state,
    selection: {
      ...state.selection,
      eventId: selectedEvent?.event_id ?? null,
      creatureId,
      shell: request.shell ?? state.selection.shell,
      causalFocus: request.causalFocus ?? state.selection.causalFocus,
      claimId: request.claimId ?? state.selection.claimId,
    },
    selectionNotice: notices.length ? notices.join(" ") : null,
    presentation: {
      ...state.presentation,
      paused: inspectionRequested ? true : state.presentation.paused,
      cursor: selectedIndex >= 0 ? selectedIndex + 1 : state.presentation.cursor,
    },
  };
}
