"use client";

import { type ReactNode, useState } from "react";

import type { MediaBus } from "../lib/audio/media-bus";
import type { CounterfactualLauncher, EvidenceCorpus } from "../lib/evidence/types";
import { FINAL_PROOFS, terminalCueEventForShell } from "../lib/media/cue-registry";
import type { FinalProofSelection } from "../lib/media/playback-machine";
import type { MirrorSessionAnswer, MirrorSessionAnswers } from "../lib/mirror/session";
import type { DomainEventV1 } from "../lib/schemas/forge";
import {
  changeTab,
  resolveRequestedSelection,
  type FieldBookTab,
  type VerifiedRunState,
} from "../lib/run-store/reducer";
import { selectPresentationState, selectSelectedEvent } from "../lib/run-store/selectors";
import { EvidenceProjection } from "./evidence/EvidenceProjection";
import { ExperimentsProjection } from "./experiments/ExperimentsProjection";
import type { MirrorPresealEvidence } from "./mirror/MirrorGiftForge";
import { FieldBookTabs } from "./navigation/FieldBookTabs";
import { RoomProjection } from "./room/RoomProjection";
import { UnlockTransition } from "./room/UnlockTransition";
import type { RoomNumber } from "./room/room-contracts";
import { AccessibleEvent } from "./shared/AccessibleEvent";
import { ErrorBoundary } from "./shared/ErrorBoundary";
import { SpecimenProjection } from "./specimen/SpecimenProjection";
import { TraceProjection } from "./trace/TraceProjection";

function projection(input: {
  tab: FieldBookTab;
  state: VerifiedRunState;
  evidence: EvidenceCorpus;
  onStateChange: (state: VerifiedRunState) => void;
  onCounterfactual?: CounterfactualLauncher;
  onOpenShell: (shell: number) => void;
  roomControls?: ReactNode;
  browserSession?: string | null;
  mediaBus?: MediaBus;
  mirrorPreseal?: MirrorPresealEvidence | null;
}): ReactNode {
  const { tab, state, evidence, onStateChange, onCounterfactual, onOpenShell, roomControls, browserSession, mediaBus, mirrorPreseal } = input;
  const onNavigate = (next: FieldBookTab) => onStateChange(changeTab(state, next));
  if (tab === "Room") {
    return (
      <RoomProjection
        state={state}
        controls={roomControls}
        browserSession={browserSession}
        mediaBus={mediaBus}
        mirrorPreseal={mirrorPreseal}
        onInspectShell={onOpenShell}
        onInspectEvent={(eventId, creatureId) => {
          const selected = resolveRequestedSelection(state, { eventId, creatureId });
          onStateChange(changeTab(selected, "Evidence"));
        }}
      />
    );
  }
  if (tab === "Trace") return <TraceProjection state={state} evidence={evidence} onNavigate={onNavigate} onStateChange={onStateChange} />;
  if (tab === "Evidence") return <EvidenceProjection state={state} evidence={evidence} onNavigate={onNavigate} />;
  if (tab === "Experiments") {
    return (
      <ExperimentsProjection
        state={state}
        evidence={evidence}
        onCounterfactual={onCounterfactual}
        onNavigate={onNavigate}
        onStateChange={onStateChange}
      />
    );
  }
  return <SpecimenProjection state={state} onNavigate={onNavigate} />;
}

export function FieldBook({
  state,
  evidence,
  onStateChange,
  onCounterfactual,
  rejectedRaw,
  mediaBus,
  mirrorConsent = false,
  mirrorAnswers = {},
  mirrorSemanticSealEventId = null,
  mirrorPreseal = null,
  onMirrorAuthorize,
  onMirrorAnswer,
  onRoomOpened,
  roomControls,
  browserSession = null,
}: Readonly<{
  state: VerifiedRunState;
  evidence: EvidenceCorpus;
  onStateChange: (state: VerifiedRunState) => void;
  onCounterfactual?: CounterfactualLauncher;
  rejectedRaw?: unknown;
  mediaBus?: MediaBus;
  mirrorConsent?: boolean;
  mirrorAnswers?: MirrorSessionAnswers;
  mirrorSemanticSealEventId?: string | null;
  mirrorPreseal?: MirrorPresealEvidence | null;
  onMirrorAuthorize?: () => void;
  onMirrorAnswer?: (answer: MirrorSessionAnswer) => void;
  onRoomOpened?: (event: DomainEventV1, presentationTime: number) => void;
  roomControls?: ReactNode;
  browserSession?: string | null;
}>) {
  const [unlock, setUnlock] = useState<(NonNullable<ReturnType<typeof terminalCueEventForShell>> & {
    readonly shell: RoomNumber;
  }) | null>(null);
  const selectedEvent = selectSelectedEvent(state);
  const presentation = selectPresentationState(state);
  const tab = state.selection.tab;
  const openShell = (shell: number) => {
    const terminal = terminalCueEventForShell(state.events, shell);
    const event = terminal?.event ?? state.events.at(-1);
    const eventPayload = event?.payload as Record<string, unknown> | undefined;
    const childId = typeof eventPayload?.child_id === "string" ? eventPayload.child_id : null;
    const selected = resolveRequestedSelection(state, {
      shell,
      eventId: event?.event_id ?? null,
      creatureId: childId,
    });
    if (terminal) setUnlock({ ...terminal, shell: shell as RoomNumber });
    if (event) onRoomOpened?.(event, event.seq);
    onStateChange(changeTab(selected, "Experiments"));
  };
  const sourceClosed = Object.keys(evidence.sourceFiles).length > 0;
  const finalProofs: FinalProofSelection = Object.fromEntries(FINAL_PROOFS.map((proof) => [proof, (
    proof === "manifest" ? state.lifecycle === "SEALED" && state.bundle !== null
      : proof === "receipt_event_chain" ? Boolean(
        state.bundle?.event_chain_head
        && state.headHash === state.bundle.event_chain_head
        && evidence.replayState?.receipt_chain_head,
      )
        : proof === "source_closure" ? state.lifecycle === "SEALED" && sourceClosed
          : proof === "cue_closure" ? state.cueMapVersion === 1
            : Boolean(state.bundle?.replay_checksum && evidence.replayState?.checksum === state.bundle.replay_checksum)
  )])) as unknown as FinalProofSelection;
  return (
    <main className="forge-field-book">
      <header className="forge-masthead">
        <div>
          <p className="collection-mark">WREN RESEARCH INSTRUMENT · LIVING WORLD</p>
          <h1>Living Ancestral Forge</h1>
          <p className="invitation">Feed the room something it can prove.</p>
        </div>
        <div
          className={`run-state state-${presentation.toLowerCase()}`}
          role="status"
          aria-label="Run evidence state"
          aria-live="polite"
        >
          <span aria-hidden="true" />
          <strong>{presentation}</strong>
          <small>{state.events.length} chain-verified events</small>
        </div>
      </header>

      <FieldBookTabs selected={tab} onSelect={(next) => onStateChange(changeTab(state, next))} />
      <AccessibleEvent event={selectedEvent} rejectedRaw={rejectedRaw} />
      {state.selectionNotice ? <p className="selection-notice" role="status">{state.selectionNotice}</p> : null}
      {state.rejectionReason ? <p className="rejection-notice" role="alert">{state.rejectionReason}</p> : null}
      <section
        id={`field-book-panel-${tab}`}
        role="tabpanel"
        aria-label={tab}
        aria-labelledby={`field-book-tab-${tab}`}
        className="field-panel"
      >
        <ErrorBoundary key={`${tab}-${selectedEvent?.event_id ?? "empty"}`} rawEvidence={selectedEvent}>
          {projection({ tab, state, evidence, onStateChange, onCounterfactual, onOpenShell: openShell, roomControls, browserSession, mediaBus, mirrorPreseal })}
        </ErrorBoundary>
      </section>
      {unlock ? (
        <UnlockTransition
          key={`${unlock.event.event_id}:${unlock.cue?.cue_id ?? "no-cue"}`}
          runId={state.runId}
          shell={unlock.shell}
          event={unlock.event}
          cue={unlock.cue}
          finalProofs={finalProofs}
          mediaBus={mediaBus}
          mirrorConsent={mirrorConsent}
          mirrorAnswer={mirrorAnswers[unlock.shell]}
          mirrorEventId={unlock.shell === 7 ? mirrorSemanticSealEventId : unlock.event.event_id}
          onMirrorAuthorize={onMirrorAuthorize}
          onMirrorAnswer={onMirrorAnswer}
          onDismiss={() => setUnlock(null)}
        />
      ) : null}
      <footer className="custody-line">
        <span>PYTHON FORGE: AUTHORITY</span>
        <span>BROWSER: VERIFIER + PROJECTION</span>
        <span>MEDIA: DISPOSABLE EVENT PROJECTION</span>
      </footer>
    </main>
  );
}
