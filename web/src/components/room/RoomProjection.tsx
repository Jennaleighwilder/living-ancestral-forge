"use client";

import { type ReactNode, useMemo } from "react";

import type { DomainEventV1 } from "../../lib/schemas/forge";
import type { VerifiedRunState } from "../../lib/run-store/reducer";
import type { MediaBus } from "../../lib/audio/media-bus";
import { terminalCueEventForShell } from "../../lib/media/cue-registry";
import {
  selectCandidatePresentation,
} from "../../lib/run-store/selectors";
import { eventIdsByMurderRoom } from "../../lib/murder/room-events";
import { projectVerifiedEvent } from "../../lib/world/project-event";
import { createWorldProjection } from "../../lib/world/world-state";
import { WorldStage } from "../world/WorldStage";
import { MurderCabinet } from "../murder/MurderCabinet";
import type { MirrorPresealEvidence } from "../mirror/MirrorGiftForge";

function payload(event: DomainEventV1): Record<string, unknown> {
  return event.payload as Record<string, unknown>;
}

export function RoomProjection({ state, controls, onInspectEvent, onInspectShell, browserSession, mediaBus, mirrorPreseal }: Readonly<{
  state: VerifiedRunState;
  controls?: ReactNode;
  onInspectEvent?: (eventId: string, childId: string) => void;
  onInspectShell?: (shell: number) => void;
  browserSession?: string | null;
  mediaBus?: MediaBus;
  mirrorPreseal?: MirrorPresealEvidence | null;
}>) {
  const world = useMemo(
    () => state.events.reduce(projectVerifiedEvent, createWorldProjection({
      runId: state.runId,
      replayChecksum: state.bundle?.replay_checksum ?? null,
    })),
    [state.bundle?.replay_checksum, state.events, state.runId],
  );
  const children = Array.from(new Set(
    state.events
      .map((event) => payload(event).child_id)
      .filter((child): child is string => typeof child === "string"),
  ));
  const terminalChildren = children
    .map((childId) => ({ childId, presentation: selectCandidatePresentation(state, childId) }))
    .filter(({ presentation }) => presentation.status !== "CANDIDATE");
  const sensoryEventsByRoom = Object.fromEntries(Array.from({ length: 6 }, (_, index) => {
    const room = index + 1;
    const terminal = terminalCueEventForShell(state.events, room);
    return terminal?.cue ? [room, {
      event_id: terminal.event.event_id,
      event_type: terminal.event.event_type,
      cue_id: terminal.cue.cue_id,
    }] : [];
  }).filter((entry) => entry.length === 2));

  return (
    <div className="room-projection">
      <header className="room-heading">
        <p className="eyebrow">THE CUPBOARD IS AWAKE</p>
        <h2>Seven rooms live inside the smallest door.</h2>
        <p>Turn only the keys the cabinet has earned. The receipts and laboratory instruments wait inside.</p>
      </header>
      <figure
        className="cabinet-portal"
        aria-label="The living seed-33 cabinet"
        data-presentation-only="true"
        data-evidence-authority="false"
      >
        <img
          src="/media/cabinet-wakes/hero-awakening-three-eye-poster-v1.webp"
          alt="An open carved woodland cabinet containing a three-eyed hare-moth, illuminated roots, tiny rooms, and the number 33."
        />
        <figcaption>
          <span>THE OUTER DOOR</span>
          <strong>Seed 33 is awake.</strong>
          <small>Presentation window · the verified event chain controls every lock</small>
        </figcaption>
      </figure>
      {controls ? (
        <section className="cabinet-key-drawer" aria-label="Cabinet seed, replay, and score controls">
          {controls}
        </section>
      ) : null}
      <WorldStage
        world={world}
        selectedCreatureId={state.selection.creatureId}
        onSelectCreature={onInspectEvent ? (childId) => {
          const creature = world.creatures[childId];
          if (creature) onInspectEvent(creature.lastEventId, childId);
        } : undefined}
      />
      {state.lifecycle === "SEALED" ? (
        <MurderCabinet
          runId={state.runId}
          browserSession={browserSession ?? null}
          verifiedEventIdsByRoom={eventIdsByMurderRoom(state.events)}
          sensoryEventsByRoom={sensoryEventsByRoom}
          mediaBus={mediaBus}
          mirrorPreseal={mirrorPreseal}
          onInspectShell={onInspectShell}
        />
      ) : (
        <section className="murder-cabinet murder-awaiting" aria-label="Murder Lock Russian-doll cabinet">
          <p>The Murder cabinet is absent until the Forge run seals.</p>
        </section>
      )}
      {terminalChildren.length ? (
        <section className="candidate-ledger" aria-label="Candidate outcome marks">
          <h3>Marks the room must remember</h3>
          <div>
            {terminalChildren.map(({ childId, presentation }) => (
              <article key={childId} className={`candidate-mark ${presentation.status.toLowerCase()}`}>
                <span
                  className="status-shape"
                  data-testid={presentation.status === "GOLD" ? "gold-thread" : "scar-notch"}
                  aria-hidden="true"
                >
                  {presentation.status === "GOLD" ? "◎" : "⌁"}
                </span>
                <strong>{presentation.status}</strong>
                <code>{childId}</code>
                <span>{presentation.authoritative ? "authoritative" : "provisional"}</span>
                {onInspectEvent ? (
                  <button
                    type="button"
                    onClick={() => {
                      const admission = [...state.events].reverse().find((event) =>
                        event.event_type === "admission.committed" && payload(event).child_id === childId,
                      );
                      if (admission) onInspectEvent(admission.event_id, childId);
                    }}
                  >
                    Inspect evidence for {childId}
                  </button>
                ) : null}
              </article>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
