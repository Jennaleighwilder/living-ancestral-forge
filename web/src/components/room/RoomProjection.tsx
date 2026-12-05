"use client";

import { type ReactNode, useMemo } from "react";

import type { DomainEventV1 } from "../../lib/schemas/forge";
import type { VerifiedRunState } from "../../lib/run-store/reducer";
import {
  selectCandidatePresentation,
  selectShellObligations,
} from "../../lib/run-store/selectors";
import { projectVerifiedEvent } from "../../lib/world/project-event";
import { createWorldProjection } from "../../lib/world/world-state";
import { WorldStage } from "../world/WorldStage";
import { ROOMS } from "./room-contracts";

function payload(event: DomainEventV1): Record<string, unknown> {
  return event.payload as Record<string, unknown>;
}

function NestedRoomStack({ index, obligations, onInspectShell }: Readonly<{
  index: number;
  obligations: readonly boolean[];
  onInspectShell?: (shell: number) => void;
}>) {
  const room = ROOMS[index];
  if (!room) return <div className="artifact-heart" aria-label="Portable artifact heart"><span>✤</span></div>;
  const open = obligations[index];
  return (
    <ol className="nested-room-stack" aria-label={index === 0 ? "Seven proof shells" : undefined}>
      <li data-room-depth={index + 1}>
        <article
          aria-label={`Proof shell ${room.numeral}: ${room.name}. ${room.question}`}
          data-research-verb={room.verb}
          data-mechanism={room.mechanism}
          data-open={open}
          className="proof-shell"
        >
          <div className="room-number-plate">
            <span className="shell-numeral">{room.numeral}</span>
            <i aria-hidden="true" />
          </div>
          <div className="room-copy">
            <p className="shell-verb">{room.verb}</p>
            <h3>{room.name}</h3>
            <span className="visually-hidden">{room.question} {room.action}</span>
          </div>
          <span className="room-sigil" aria-hidden="true">{room.sigil}</span>
          <div className="room-gear" aria-hidden="true"><span /><span /><span /></div>
          <strong className="shell-state">{open ? "OPEN" : "WITHHELD"}</strong>
          {open && onInspectShell ? (
            <button
              type="button"
              aria-label={`Open ${room.name} bench`}
              onClick={() => onInspectShell(room.number)}
            >
              Turn key
            </button>
          ) : <span className="withheld-key">awaiting its event</span>}
        </article>
        <NestedRoomStack index={index + 1} obligations={obligations} onInspectShell={onInspectShell} />
      </li>
    </ol>
  );
}

export function RoomProjection({ state, controls, onInspectEvent, onInspectShell }: Readonly<{
  state: VerifiedRunState;
  controls?: ReactNode;
  onInspectEvent?: (eventId: string, childId: string) => void;
  onInspectShell?: (shell: number) => void;
}>) {
  const obligations = selectShellObligations(state);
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
      <section
        className="music-box-cabinet"
        aria-label="Nested music-box treehouse cabinet"
        data-verified-roots={world.threadkeeper.connections.length}
      >
        <div className="treehouse-canopy" aria-hidden="true"><i /><i /><i /><i /><i /></div>
        <header>
          <div>
            <p className="eyebrow">THE ROOT-GROWN INSTRUMENT</p>
            <h3>A house inside a box inside a tree.</h3>
          </div>
          <p>Turn an earned key. Each smaller chamber carries every verified room around it.</p>
        </header>
        <div className="treehouse-trunk">
          <NestedRoomStack index={0} obligations={obligations} onInspectShell={onInspectShell} />
        </div>
        <svg className="cabinet-root-system" viewBox="0 0 1000 160" role="img" aria-label={`${world.threadkeeper.connections.length} verified lineage roots under the cabinet`}>
          <path d="M500 4C470 42 388 43 330 88S197 98 84 150M500 4c25 37 110 42 172 85s142 50 247 61M495 18c-32 51-20 87-2 135M440 54c-74 26-113 60-151 99M558 54c73 26 110 61 150 99" />
          <circle cx="500" cy="10" r="7" />
        </svg>
      </section>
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
